import { addDays, type CivilDate, today } from "@rito/module-kit";
import type { SyncCursorRecord } from "../../repositories/sync-cursor-repository.ts";

/** Uma intimação de até 3 meses ainda pode ter prazo correndo (suspensão, prazo em dobro, recesso). */
const FIRST_LOOKBACK_DAYS = 90;
/** O tribunal pode publicar com atraso ou retificar: os últimos dias são sempre relidos. */
export const OVERLAP_DAYS = 7;
/** Uma vez por dia relê mais longe, para achar publicação e cancelamento tardios. */
const DEEP_LOOKBACK_DAYS = 30;
/** Período gravado de uma vez. Se cair no meio, a próxima consulta continua do último gravado. */
const WINDOW_DAYS = 10;

export interface Window {
	from: CivilDate;
	to: CivilDate;
	/** Inclui dia que o DJEN não vem entregando: falha aqui é esperada. */
	suspect?: boolean;
}

/** Primeiro o trecho que já foi lido, de uma vez; depois o novo, em períodos curtos para poder retomar. */
export function windowsFor(
	cursor: Pick<SyncCursorRecord, "coveredThrough" | "lastSuccessAt">,
	until: CivilDate,
): Window[] {
	const { coveredThrough, lastSuccessAt } = cursor;
	const deep = lastSuccessAt !== null && today(lastSuccessAt) < until;
	const deepFrom = addDays(until, -DEEP_LOOKBACK_DAYS);
	const usualFrom = coveredThrough
		? addDays(coveredThrough, -OVERLAP_DAYS)
		: addDays(until, -FIRST_LOOKBACK_DAYS);
	let from = deep && deepFrom < usualFrom ? deepFrom : usualFrom;
	let end = addDays(coveredThrough ?? from, WINDOW_DAYS - 1);
	const windows: Window[] = [];
	while (from <= until) {
		const to = end < until ? end : until;
		windows.push({ from, to });
		from = addDays(to, 1);
		end = addDays(from, WINDOW_DAYS - 1);
	}
	return windows;
}

export const daysIn = (window: Window, days: Iterable<CivilDate>) =>
	[...days].filter((day) => day >= window.from && day <= window.to).sort();

/** O período sem estes dias, em pedaços, do mais antigo para o mais novo. */
export function without(window: Window, days: Iterable<CivilDate>): Window[] {
	const pieces: Window[] = [];
	let { from } = window;
	for (const day of daysIn(window, days)) {
		if (from < day) pieces.push({ from, to: addDays(day, -1) });
		from = addDays(day, 1);
	}
	if (from <= window.to) pieces.push({ from, to: window.to });
	return pieces;
}
