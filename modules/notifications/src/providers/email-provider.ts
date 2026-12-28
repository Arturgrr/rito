import type { Mail, Mailer } from "@rito/mailer";
import { CircuitBreaker } from "@rito/module-kit";

const SEND_TIMEOUT_MS = 20_000;

export class EmailProvider {
	readonly #mailer: Mailer;
	readonly #breaker = new CircuitBreaker({ service: "O envio de e-mail" });
	#failing = false;

	constructor(deps: { mailer: Mailer }) {
		this.#mailer = deps.mailer;
	}

	get configured(): boolean {
		return this.#mailer.configured;
	}

	/** Último envio falhou, neste processo. */
	get failing(): boolean {
		return this.#failing;
	}

	async send(mail: Mail): Promise<void> {
		try {
			await this.#breaker.run(() => withTimeout(this.#mailer.send(mail)));
			this.#failing = false;
		} catch (error) {
			this.#failing = true;
			throw error;
		}
	}
}

/** A chave de idempotência cobre o caso de o envio terminar depois do tempo limite. */
async function withTimeout<T>(work: Promise<T>): Promise<T> {
	let timer: NodeJS.Timeout | undefined;
	const expired = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => reject(new Error("O serviço de e-mail não respondeu a tempo.")),
			SEND_TIMEOUT_MS,
		);
	});
	try {
		return await Promise.race([work, expired]);
	} finally {
		clearTimeout(timer);
	}
}
