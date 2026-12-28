import { AppError } from "./errors.ts";

export const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function retry<T>(
	operation: (attempt: number) => Promise<T>,
	options: {
		attempts: number;
		baseDelayMs: number;
		shouldRetry?: (error: unknown) => boolean;
	},
): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await operation(attempt);
		} catch (error) {
			const retryable = options.shouldRetry?.(error) ?? true;
			if (attempt >= options.attempts || !retryable) throw error;
			await sleep(options.baseDelayMs * 2 ** (attempt - 1));
		}
	}
}

/** Para de insistir num serviço externo que está fora do ar e tenta de novo depois de um tempo. */
export class CircuitBreaker {
	#failures = 0;
	#openUntil = 0;
	readonly #service: string;
	readonly #threshold: number;
	readonly #cooldownMs: number;
	readonly #now: () => number;
	readonly #isOutage: (error: unknown) => boolean;

	constructor(options: {
		service: string;
		threshold?: number;
		cooldownMs?: number;
		/** Só estes erros contam como serviço fora do ar. Recusa a um pedido específico não conta. */
		isOutage?: (error: unknown) => boolean;
		now?: () => number;
	}) {
		this.#service = options.service;
		this.#threshold = options.threshold ?? 5;
		this.#cooldownMs = options.cooldownMs ?? 60_000;
		this.#isOutage = options.isOutage ?? (() => true);
		this.#now = options.now ?? Date.now;
	}

	get isOpen(): boolean {
		return this.#now() < this.#openUntil;
	}

	async run<T>(operation: () => Promise<T>): Promise<T> {
		if (this.isOpen) {
			throw new AppError(
				"external_unavailable",
				`${this.#service} está fora do ar no momento.`,
				{ service: this.#service },
			);
		}
		try {
			const result = await operation();
			this.#failures = 0;
			return result;
		} catch (error) {
			if (!this.#isOutage(error)) throw error;
			this.#failures += 1;
			if (this.#failures >= this.#threshold) {
				this.#openUntil = this.#now() + this.#cooldownMs;
			}
			throw error;
		}
	}
}
