import { SourcePaused } from "../usecases/court-sync/source-error.ts";
import type { Clock } from "./clock-provider.ts";

/**
 * Fila única de chamadas a uma fonte. O limite do tribunal é por endereço de rede, então vale para
 * todos os escritórios e rotinas juntos.
 */
export class RequestSpacer {
	readonly #clock: Clock;
	readonly #intervalMs: number;
	readonly #maxPauseMs: number;
	#nextAt = 0;
	#tail: Promise<unknown> = Promise.resolve();

	constructor(options: {
		clock: Clock;
		intervalMs: number;
		/** Acima disto não vale segurar a rotina: falha e tenta no próximo horário. */
		maxPauseMs: number;
	}) {
		this.#clock = options.clock;
		this.#intervalMs = options.intervalMs;
		this.#maxPauseMs = options.maxPauseMs;
	}

	run<T>(operation: () => Promise<T>): Promise<T> {
		const turn = this.#tail.then(async () => {
			const wait = this.#nextAt - this.#clock.now().getTime();
			if (wait > this.#maxPauseMs) {
				throw new SourcePaused(
					"O tribunal pediu para esperar antes de novas consultas.",
				);
			}
			if (wait > 0) await this.#clock.sleep(wait);
			try {
				return await operation();
			} finally {
				this.pause(this.#intervalMs);
			}
		});
		this.#tail = turn.catch(() => {});
		return turn;
	}

	/** Segura todas as próximas chamadas por pelo menos `ms`. */
	pause(ms: number): void {
		this.#nextAt = Math.max(this.#nextAt, this.#clock.now().getTime() + ms);
	}
}

/** `Retry-After` vem em segundos ou como data. */
export function retryAfterMs(header: string | null, now: Date): number | null {
	if (!header) return null;
	const seconds = Number(header);
	if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
	const at = Date.parse(header);
	return Number.isNaN(at) ? null : Math.max(0, at - now.getTime());
}
