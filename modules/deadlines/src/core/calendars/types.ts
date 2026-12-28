import type { CivilDate } from "@rito/module-kit";

export type DayKind =
	/** Sem expediente. Não conta, não recebe publicação e não recebe vencimento. */
	| "closed"
	/** Recesso de 20/12 a 06/01. Sem expediente, mas o prazo que não se suspende corre nele. */
	| "recess"
	/** Há expediente, mas o tribunal suspendeu os prazos. */
	| "suspended"
	/** Ponto facultativo. Conta como dia útil, com aviso: contar a mais adianta o prazo, nunca atrasa. */
	| "optional"
	/** Feriado só em algumas cidades. Conta como dia útil, com aviso. */
	| "local";

export interface CalendarDay {
	date: CivilDate;
	kind: DayKind;
	name: string;
}

export interface CalendarSource {
	title: string;
	url: string;
}

export interface CourtYear {
	courtCode: string;
	year: number;
	/**
	 * `official`: calendário do ano publicado pelo tribunal. `partial`: só alguns dias confirmados em
	 * fonte oficial; para o resto do ano, vale a conta conservadora e `officialCalendar` é `false`.
	 */
	coverage: "official" | "partial";
	sources: CalendarSource[];
	/** Dia em que uma pessoa ou agente leu a fonte. */
	capturedOn: CivilDate;
	/** Limite da fonte que precisa aparecer junto do resultado. */
	note?: string;
	days: CalendarDay[];
}

/** `days(2026, "closed", { "02-16": "Carnaval" })` */
export function days(
	year: number,
	kind: DayKind,
	names: Record<string, string>,
): CalendarDay[] {
	return Object.entries(names).map(([monthDay, name]) => ({
		date: `${year}-${monthDay}`,
		kind,
		name,
	}));
}

/** 01 a 06/01 e 20 a 31/12: Lei 5.010/1966, art. 62, I, e LC-MG 59/2001, art. 313, § 5º, II. */
export function recess(year: number): CalendarDay[] {
	const january = [1, 2, 3, 4, 5, 6].map((day) => `01-0${day}`);
	const december = Array.from({ length: 12 }, (_, index) => `12-${20 + index}`);
	return [...january, ...december].map((monthDay) => ({
		date: `${year}-${monthDay}`,
		kind: "recess",
		name: "recesso forense",
	}));
}
