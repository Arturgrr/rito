import { queryOptions } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api.ts";

/** `needs-install`: no iPhone e no iPad, só app na Tela de Início recebe push. */
export type PushState =
	"not-configured" | "unsupported" | "needs-install" | "denied" | "off" | "on";

export const pushStateQuery = (userId: string) =>
	queryOptions({
		queryKey: ["push-device", userId],
		queryFn: ({ signal }) => readPushState(userId, signal),
		// A permissão muda nas configurações do navegador, fora do Rito.
		staleTime: 0,
	});

async function publicKey(signal?: AbortSignal): Promise<string | null> {
	const response = await unwrap(
		api.GET("/notifications/push/public-key", signal ? { signal } : {}),
	);
	return response.publicKey;
}

/** O navegador só sabe que há inscrição, não de quem. Outra conta no mesmo aparelho pareceria ativada. */
const ownerKey = "rito:push-owner";

function supportsPush(): boolean {
	return (
		"serviceWorker" in navigator &&
		"PushManager" in window &&
		"Notification" in window
	);
}

export function isAppleMobile({
	userAgent,
	maxTouchPoints,
}: Pick<Navigator, "userAgent" | "maxTouchPoints">): boolean {
	// O iPad se apresenta como Mac, mas Mac não tem tela de toque.
	return (
		/iPhone|iPad|iPod/.test(userAgent) ||
		(/Macintosh/.test(userAgent) && maxTouchPoints > 1)
	);
}

async function readPushState(
	userId: string,
	signal: AbortSignal,
): Promise<PushState> {
	if ((await publicKey(signal)) === null) return "not-configured";
	if (!supportsPush()) {
		return isAppleMobile(navigator) ? "needs-install" : "unsupported";
	}
	if (Notification.permission === "denied") return "denied";
	const registration = await navigator.serviceWorker.getRegistration();
	const subscription = await registration?.pushManager.getSubscription();
	return subscription && localStorage.getItem(ownerKey) === userId
		? "on"
		: "off";
}

/** Chame direto no clique: Safari e Firefox recusam o pedido de permissão feito depois de uma espera. */
export async function enablePush(userId: string): Promise<PushState> {
	const permission = await Notification.requestPermission();
	if (permission !== "granted") {
		return permission === "denied" ? "denied" : "off";
	}
	const key = await publicKey();
	if (!key) return "not-configured";
	await navigator.serviceWorker.register("/sw.js");
	const { pushManager } = await navigator.serviceWorker.ready;
	// Inscrição antiga pode ser de outra conta ou de uma chave que o servidor já trocou.
	await (await pushManager.getSubscription())?.unsubscribe();
	const subscription = await pushManager.subscribe({
		userVisibleOnly: true,
		applicationServerKey: key,
	});
	try {
		const { p256dh = "", auth = "" } = subscription.toJSON().keys ?? {};
		await unwrap(
			api.POST("/notifications/push/subscriptions", {
				body: { endpoint: subscription.endpoint, p256dh, auth },
			}),
		);
	} catch (error) {
		// Inscrito só no navegador, a tela diria "ativado" e nenhum aviso chegaria.
		await subscription.unsubscribe();
		throw error;
	}
	localStorage.setItem(ownerKey, userId);
	return "on";
}

export async function disablePush(): Promise<void> {
	const registration = await navigator.serviceWorker.getRegistration();
	const subscription = await registration?.pushManager.getSubscription();
	if (subscription) {
		await unwrap(
			api.DELETE("/notifications/push/subscriptions", {
				params: { query: { endpoint: subscription.endpoint } },
			}),
		);
		await subscription.unsubscribe();
	}
	localStorage.removeItem(ownerKey);
}
