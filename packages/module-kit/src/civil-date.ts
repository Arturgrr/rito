import { z } from "zod";

/**
 * Data sem hora nem fuso, `AAAA-MM-DD`. Prazo e data de publicação são SEMPRE isto, nunca `Date`:
 * converter para `Date` desloca um dia conforme o fuso do servidor.
 */
export const civilDate = z.iso.date();
export type CivilDate = z.output<typeof civilDate>;

export const OFFICE_TIME_ZONE = "America/Sao_Paulo";

export function today(now: Date = new Date()): CivilDate {
	return new Intl.DateTimeFormat("en-CA", {
		timeZone: OFFICE_TIME_ZONE,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(now);
}

export function addDays(date: CivilDate, days: number): CivilDate {
	const utc = new Date(`${date}T00:00:00Z`);
	utc.setUTCDate(utc.getUTCDate() + days);
	return utc.toISOString().slice(0, 10);
}

/** 0 = domingo, 6 = sábado. */
export function weekday(date: CivilDate): number {
	return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function daysBetween(from: CivilDate, to: CivilDate): number {
	return Math.round(
		(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
			86_400_000,
	);
}
