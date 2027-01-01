/**
 * Data civil é sempre texto `AAAA-MM-DD`. Aqui `Date` só aparece em UTC, para contar dias:
 * convertê-la para o fuso local deslocaria o prazo em um dia.
 */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const OFFICE_TIME_ZONE = "America/Sao_Paulo";

function utc(date: string): Date {
	return new Date(`${date}T00:00:00Z`);
}

export function isCivilDate(value: string): boolean {
	const match = ISO_DATE.exec(value);
	if (!match || Number(match[1]) < 1900) return false;
	const date = utc(value);
	return !Number.isNaN(date.getTime()) && toIso(date) === value;
}

function toIso(date: Date): string {
	return date.toISOString().slice(0, 10);
}

export function todayInOffice(now: Date = new Date()): string {
	return new Intl.DateTimeFormat("en-CA", {
		timeZone: OFFICE_TIME_ZONE,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(now);
}

/** `2026-03-09` vira `09/03/2026`. */
export function formatCivilDate(date: string): string {
	const match = ISO_DATE.exec(date);
	return match ? `${match[3]}/${match[2]}/${match[1]}` : date;
}

/** `2026-03-09` vira `segunda-feira, 9 de março de 2026`. */
export function formatCivilDateLong(date: string): string {
	if (!isCivilDate(date)) return date;
	return new Intl.DateTimeFormat("pt-BR", {
		timeZone: "UTC",
		dateStyle: "full",
	}).format(utc(date));
}

export function addDays(date: string, days: number): string {
	const result = utc(date);
	result.setUTCDate(result.getUTCDate() + days);
	return toIso(result);
}

/** Mesmo dia em outro mês; 31 de janeiro mais um mês é o último dia de fevereiro. */
export function addMonths(date: string, months: number): string {
	const start = utc(date);
	const day = start.getUTCDate();
	start.setUTCDate(1);
	start.setUTCMonth(start.getUTCMonth() + months + 1, 0);
	start.setUTCDate(Math.min(day, start.getUTCDate()));
	return toIso(start);
}

/** Semanas de domingo a sábado que cobrem o mês da data, com dias vizinhos para completar. */
export function monthGrid(date: string): string[][] {
	const first = `${date.slice(0, 7)}-01`;
	const start = addDays(first, -utc(first).getUTCDay());
	const nextMonth = addMonths(first, 1);
	const weeks: string[][] = [];
	for (let day = start; day < nextMonth; day = addDays(day, 7)) {
		weeks.push(Array.from({ length: 7 }, (_, index) => addDays(day, index)));
	}
	return weeks;
}

export function formatMonth(date: string): string {
	return new Intl.DateTimeFormat("pt-BR", {
		timeZone: "UTC",
		month: "long",
		year: "numeric",
	}).format(utc(`${date.slice(0, 7)}-01`));
}

/** Põe as barras enquanto a pessoa digita. Aceita também `9/3/2026` e `2026-03-09` colados. */
export function maskDate(text: string): string {
	const trimmed = text.trim();
	if (isCivilDate(trimmed)) return formatCivilDate(trimmed);
	const parts = trimmed.split(/\D+/);
	const digits = parts
		.map((part, index) =>
			index < 2 && index < parts.length - 1 && part.length === 1
				? `0${part}`
				: part,
		)
		.join("")
		.slice(0, 8);
	return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)]
		.filter(Boolean)
		.join("/");
}

/** Devolve `AAAA-MM-DD`, ou `null` se `dd/mm/aaaa` estiver incompleta ou não existir. */
export function parseBrazilianDate(text: string): string | null {
	const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
	if (!match) return null;
	const iso = `${match[3]}-${match[2]}-${match[1]}`;
	return isCivilDate(iso) ? iso : null;
}
