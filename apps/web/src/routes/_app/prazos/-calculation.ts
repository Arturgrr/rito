import { addDays, monthGrid } from "@rito/ui/lib/civil-date";
import { daysBetween } from "@/lib/relative-date.ts";
import type { Computation } from "./-queries.ts";

type Skipped = Computation["skipped"];

export interface SkippedRange {
	from: string;
	to: string;
	reason: string;
}

const isWeekend = (reason: string) =>
	reason === "sábado" || reason === "domingo";

/**
 * Resume os dias que não contaram: junta os seguidos com o mesmo motivo. Fim de semana no meio de uma
 * suspensão faz parte dela; os outros ficam em uma lista só.
 */
export function groupSkipped(skipped: Skipped): {
	weekends: string[];
	ranges: SkippedRange[];
} {
	const days = [...skipped].sort((a, b) => a.date.localeCompare(b.date));
	const ranges: SkippedRange[] = [];
	const weekends: string[] = [];
	let pending: string[] = [];
	for (const { date, reason } of days) {
		if (isWeekend(reason)) {
			pending.push(date);
			continue;
		}
		const last = ranges.at(-1);
		const between = last ? daysBetween(last.to, date) - 1 : -1;
		const absorbed = last?.reason === reason && pending.length === between;
		if (last && absorbed) {
			last.to = date;
		} else {
			weekends.push(...pending);
			ranges.push({ from: date, to: date, reason });
		}
		pending = [];
	}
	weekends.push(...pending);
	return { weekends, ranges };
}

export interface CountedDay {
	date: string;
	/** Número do dia na contagem; `null` se o dia não contou ou está fora dela. */
	number: number | null;
	skipped: string | null;
	mark: "published" | "due" | null;
}

/** Acima disto o calendário não ajuda mais a conferir. */
const MAX_DAYS = 200;

/**
 * Calendário da conta, com o número de cada dia contado. Devolve `null` se for longo demais ou se a
 * numeração não fechar com o total: melhor não mostrar do que mostrar uma conferência errada.
 */
export function countingCalendar(
	result: Computation,
	total: number,
): { month: string; weeks: (CountedDay | null)[][] }[] | null {
	if (daysBetween(result.publishedOn, result.dueOn) > MAX_DAYS) return null;
	const reasons = new Map(
		result.skipped.map(({ date, reason }) => [date, reason]),
	);
	const days = new Map<string, CountedDay>();
	let number = 0;
	for (
		let date = result.publishedOn;
		date <= result.dueOn;
		date = addDays(date, 1)
	) {
		const skipped = reasons.get(date) ?? null;
		const counts = date >= result.startsOn && skipped === null;
		if (counts) number++;
		days.set(date, {
			date,
			number: counts ? number : null,
			skipped,
			mark:
				date === result.publishedOn
					? "published"
					: date === result.dueOn
						? "due"
						: null,
		});
	}
	if (number !== total) return null;
	const months = [...new Set([...days.keys()].map((date) => date.slice(0, 7)))];
	return months.map((month) => ({
		month: `${month}-01`,
		weeks: monthGrid(`${month}-01`)
			.map((week) =>
				week.map((date): CountedDay | null =>
					date.startsWith(month)
						? (days.get(date) ?? {
								date,
								number: null,
								skipped: null,
								mark: null,
							})
						: null,
				),
			)
			// Semanas sem nenhum dia da conta só alongariam a tela.
			.filter((week) => week.some((day) => day && days.has(day.date))),
	}));
}

/** `15 dias úteis`, `1 dia corrido`, `30 dias úteis (15 em dobro)`. */
export function describeTerm(term: {
	days: number;
	counting: "business_days" | "calendar_days";
	doubled?: boolean;
}): string {
	const total = term.doubled ? term.days * 2 : term.days;
	const unit =
		term.counting === "business_days"
			? total === 1
				? "dia útil"
				: "dias úteis"
			: total === 1
				? "dia corrido"
				: "dias corridos";
	return `${total} ${unit}${term.doubled ? ` (${term.days} em dobro)` : ""}`;
}
