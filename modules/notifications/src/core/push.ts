import { createHash, ECDH } from "node:crypto";
import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	CircuitBreaker,
	type RequestContext,
} from "@rito/module-kit";
import { and, count, desc, eq, ne, type SQL } from "drizzle-orm";
import { sendNotification } from "web-push";
import { pushSubscriptions } from "../database/schema/index.ts";

const MAX_DEVICES = 20;
const TIMEOUT_MS = 10_000;

/** O endereço vem do navegador, e o servidor faz uma chamada para ele. Só os serviços conhecidos valem. */
const PUSH_HOSTS = [
	{ service: "Google", host: /^fcm\.googleapis\.com$/ },
	{
		service: "Mozilla",
		host: /^(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
	},
	{ service: "Apple", host: /^(?:[a-z0-9-]+\.)*push\.apple\.com$/ },
	{ service: "Microsoft", host: /^(?:[a-z0-9-]+\.)+notify\.windows\.com$/ },
] as const;

const serviceOf = (hostname: string) =>
	PUSH_HOSTS.find(({ host }) => host.test(hostname))?.service ?? null;

export function isPushEndpoint(value: string): boolean {
	const url = URL.parse(value);
	return (
		url !== null &&
		url.protocol === "https:" &&
		url.port === "" &&
		url.username === "" &&
		url.password === "" &&
		serviceOf(url.hostname) !== null
	);
}

/** Chave malformada faria todo envio falhar, e as falhas contam para o disjuntor de todos. */
function isPublicKey(value: string): boolean {
	try {
		ECDH.convertKey(value, "prime256v1", "base64url", "hex", "compressed");
		return true;
	} catch {
		return false;
	}
}

export interface PushDeviceView {
	id: string;
	/** SHA-256 do endereço, em hexadecimal. O endereço completo funciona como senha e não sai daqui. */
	endpointHash: string;
	service: string | null;
	createdAt: string;
}

export interface PushTarget {
	endpoint: string;
	p256dh: string;
	auth: string;
}

export interface PushMessage {
	title: string;
	body: string;
	url: string;
	/** Reenvio com a mesma etiqueta substitui o aviso no aparelho. */
	tag: string;
}

export interface PushSender {
	readonly publicKey: string;
	/** `gone`: o aparelho cancelou a inscrição e ela deve ser apagada. */
	send(target: PushTarget, message: PushMessage): Promise<"sent" | "gone">;
}

export function createPushSender(vapid: {
	subject: string;
	publicKey: string;
	privateKey: string;
}): PushSender {
	const breaker = new CircuitBreaker({ service: "O serviço de push" });
	return {
		publicKey: vapid.publicKey,
		async send(target, message) {
			if (!isPushEndpoint(target.endpoint)) return "gone";
			return breaker.run(async () => {
				try {
					await sendNotification(
						{
							endpoint: target.endpoint,
							keys: { p256dh: target.p256dh, auth: target.auth },
						},
						JSON.stringify(message),
						{
							vapidDetails: vapid,
							TTL: 12 * 60 * 60,
							urgency: "high",
							timeout: TIMEOUT_MS,
						},
					);
					return "sent";
				} catch (error) {
					const status = statusOf(error);
					if (status === 404 || status === 410) return "gone";
					// A mensagem original traz o endereço do aparelho, que funciona como senha.
					throw new Error(
						status === undefined
							? "O serviço de push não respondeu."
							: `O serviço de push recusou o envio (${status}).`,
					);
				}
			});
		},
	};
}

function statusOf(error: unknown): number | undefined {
	if (typeof error !== "object" || error === null || !("statusCode" in error)) {
		return undefined;
	}
	return typeof error.statusCode === "number" ? error.statusCode : undefined;
}

export function createPushService(db: ModuleDb, sender: PushSender | null) {
	async function remove(ctx: RequestContext, which: SQL): Promise<void> {
		assertHuman(ctx, "push_subscription.delete");
		const { userId } = ctx.actor;
		await db.run(ctx, async ({ tx, audit }) => {
			const removed = await tx
				.delete(pushSubscriptions)
				.where(and(which, eq(pushSubscriptions.userId, userId)))
				.returning({ id: pushSubscriptions.id });
			if (removed.length === 0) return;
			await audit({
				action: "push_subscription.deleted",
				entityType: "push_subscription",
				entityId: null,
				summary: "Avisos por push desativados em um aparelho.",
			});
		});
	}

	return {
		publicKey: () => ({ publicKey: sender?.publicKey ?? null }),

		async subscribe(ctx: RequestContext, target: PushTarget): Promise<void> {
			assertHuman(ctx, "push_subscription.create");
			const { userId } = ctx.actor;
			if (!sender) {
				throw new AppError(
					"unprocessable",
					"O aviso por push não foi configurado no servidor.",
				);
			}
			if (!isPushEndpoint(target.endpoint)) {
				throw new AppError(
					"invalid_input",
					"Este navegador usa um serviço de push que o Rito não reconhece.",
				);
			}
			if (!isPublicKey(target.p256dh)) {
				throw new AppError(
					"invalid_input",
					"O navegador enviou uma chave de push inválida.",
				);
			}
			await db.run(ctx, async ({ tx, audit }) => {
				const [devices] = await tx
					.select({ total: count() })
					.from(pushSubscriptions)
					.where(
						and(
							eq(pushSubscriptions.userId, userId),
							ne(pushSubscriptions.endpoint, target.endpoint),
						),
					);
				if ((devices?.total ?? 0) >= MAX_DEVICES) {
					throw new AppError(
						"unprocessable",
						"Há aparelhos demais recebendo avisos. Desative algum antes.",
					);
				}
				const keys = { p256dh: target.p256dh, auth: target.auth };
				// O mesmo navegador pode trocar de pessoa: vale quem ativou por último.
				await tx
					.insert(pushSubscriptions)
					.values({ ...target, tenantId: ctx.tenantId, userId })
					.onConflictDoUpdate({
						target: [pushSubscriptions.tenantId, pushSubscriptions.endpoint],
						set: { ...keys, userId, updatedAt: new Date() },
					});
				await audit({
					action: "push_subscription.created",
					entityType: "push_subscription",
					entityId: null,
					summary: "Avisos por push ativados em um aparelho.",
				});
			});
		},

		async listDevices(ctx: RequestContext): Promise<PushDeviceView[]> {
			assertHuman(ctx, "push_subscription.list");
			const { userId } = ctx.actor;
			const rows = await db.run(ctx, ({ tx }) =>
				tx
					.select()
					.from(pushSubscriptions)
					.where(eq(pushSubscriptions.userId, userId))
					.orderBy(desc(pushSubscriptions.id)),
			);
			return rows.map(({ id, endpoint, createdAt }) => ({
				id,
				endpointHash: createHash("sha256").update(endpoint).digest("hex"),
				service: serviceOf(new URL(endpoint).hostname),
				createdAt: createdAt.toISOString(),
			}));
		},

		unsubscribe: (ctx: RequestContext, endpoint: string) =>
			remove(ctx, eq(pushSubscriptions.endpoint, endpoint)),

		/** Para um aparelho perdido, de que a pessoa não tem mais o endereço. */
		removeDevice: (ctx: RequestContext, id: string) =>
			remove(ctx, eq(pushSubscriptions.id, id)),
	};
}
