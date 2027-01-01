import { CircuitBreaker } from "@rito/module-kit";
import { sendNotification } from "web-push";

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

export const pushServiceOf = (hostname: string) =>
	PUSH_HOSTS.find(({ host }) => host.test(hostname))?.service ?? null;

export function isPushEndpoint(value: string): boolean {
	const url = URL.parse(value);
	return (
		url !== null &&
		url.protocol === "https:" &&
		url.port === "" &&
		url.username === "" &&
		url.password === "" &&
		pushServiceOf(url.hostname) !== null
	);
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

export interface PushProvider {
	readonly publicKey: string;
	/** `gone`: o aparelho cancelou a inscrição e ela deve ser apagada. */
	send(target: PushTarget, message: PushMessage): Promise<"sent" | "gone">;
}

export interface VapidKeys {
	subject: string;
	publicKey: string;
	privateKey: string;
}

export class WebPushProvider implements PushProvider {
	readonly #vapid: VapidKeys;
	readonly #breaker = new CircuitBreaker({ service: "O serviço de push" });

	constructor(vapid: VapidKeys) {
		this.#vapid = vapid;
	}

	get publicKey(): string {
		return this.#vapid.publicKey;
	}

	async send(
		target: PushTarget,
		message: PushMessage,
	): Promise<"sent" | "gone"> {
		if (!isPushEndpoint(target.endpoint)) return "gone";
		return this.#breaker.run(async () => {
			try {
				await sendNotification(
					{
						endpoint: target.endpoint,
						keys: { p256dh: target.p256dh, auth: target.auth },
					},
					JSON.stringify(message),
					{
						vapidDetails: this.#vapid,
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
	}
}

function statusOf(error: unknown): number | undefined {
	if (typeof error !== "object" || error === null || !("statusCode" in error)) {
		return undefined;
	}
	return typeof error.statusCode === "number" ? error.statusCode : undefined;
}
