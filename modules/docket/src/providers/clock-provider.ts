import { sleep } from "@rito/module-kit";

/** Relógio e espera trocáveis no teste. */
export interface Clock {
	now(): Date;
	sleep(ms: number): Promise<void>;
}

export const systemClock: Clock = { now: () => new Date(), sleep };
