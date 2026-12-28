import { addDays, addMonths, monthGrid } from "@rito/ui/lib/civil-date";
import { formatCivilDate, formatTime, todayInOffice } from "@/lib/format.ts";
import { normalizeTime } from "@/lib/masks.ts";
import { formatDayWithWeekday } from "@/lib/relative-date.ts";

/*
 * O escritório fica no fuso de São Paulo e a agenda é sempre nele, mesmo com o aparelho em outro lugar.
 * Aqui dia é `AAAA-MM-DD` e hora é `HH:MM` de São Paulo; só `officeInstant` cria instante.
 */

const clock = new Intl.DateTimeFormat("en-CA", {
	timeZone: "America/Sao_Paulo",
	hourCycle: "h23",
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
});

/** O que o relógio de São Paulo marca, lido como se fosse UTC. */
function officeClock(ms: number): number {
	const parts = Object.fromEntries(
		clock.formatToParts(new Date(ms)).map(({ type, value }) => [type, value]),
	);
	return Date.parse(
		`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`,
	);
}

/** Dia e hora de São Paulo viram instante ISO. Vale também se o horário de verão voltar. */
export function officeInstant(date: string, time: string): string {
	const wanted = Date.parse(`${date}T${time}:00Z`);
	const guess = wanted - (officeClock(wanted) - wanted);
	const drift = officeClock(guess) - wanted;
	return new Date(guess - drift).toISOString();
}

/** Se o que foi digitado, de qualquer jeito, é uma hora que existe. */
export const isTime = (typed: string): boolean =>
	/^([01]\d|2[0-3]):[0-5]\d$/.test(normalizeTime(typed));

export type View = "lista" | "semana" | "mes";

/** Dias em que a lista olha para a frente. */
const LIST_DAYS = 30;

function startOfWeek(day: string): string {
	return addDays(day, -new Date(`${day}T00:00:00Z`).getUTCDay());
}

/** Dias que a visão mostra, os dois incluídos. No mês entram os dias vizinhos da grade. */
export function periodOf(
	view: View,
	day: string,
): { from: string; to: string } {
	if (view === "semana") {
		const from = startOfWeek(day);
		return { from, to: addDays(from, 6) };
	}
	if (view === "mes") {
		const grid = monthGrid(day);
		return {
			from: grid[0]?.[0] ?? day,
			to: grid.at(-1)?.at(-1) ?? day,
		};
	}
	return { from: day, to: addDays(day, LIST_DAYS - 1) };
}

/** Dia de referência da página anterior (`-1`) ou da próxima (`1`). */
export function shift(view: View, day: string, direction: 1 | -1): string {
	if (view === "semana") return addDays(day, 7 * direction);
	if (view === "mes") return addMonths(day, direction);
	return addDays(day, LIST_DAYS * direction);
}

export function daysBetween(from: string, to: string): string[] {
	const days: string[] = [];
	for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
	return days;
}

export interface Timed {
	allDay: boolean;
	startsAt: string;
	endsAt: string;
	startsOn: string;
	endsOn: string;
}

/** Compromissos de cada dia. O que dura vários dias aparece em todos eles. */
export function byDay<Item extends Timed>(
	items: readonly Item[],
	from: string,
	to: string,
): Map<string, Item[]> {
	const days = new Map(
		daysBetween(from, to).map((day): [string, Item[]] => [day, []]),
	);
	for (const item of items) {
		const first = item.startsOn > from ? item.startsOn : from;
		const last = item.endsOn < to ? item.endsOn : to;
		for (const day of daysBetween(first, last)) days.get(day)?.push(item);
	}
	for (const list of days.values()) {
		list.sort(
			(a, b) =>
				Number(b.allDay) - Number(a.allDay) ||
				Date.parse(a.startsAt) - Date.parse(b.startsAt),
		);
	}
	return days;
}

/** Horário dentro de um dia: `14:00 às 15:30`, ou só a parte que cai nesse dia. */
export function timeOnDay(item: Timed, day: string): string {
	const starts = item.startsOn === day;
	const ends = item.endsOn === day;
	if (item.allDay || !(starts || ends)) return "Dia inteiro";
	if (starts && ends) {
		return `${formatTime(item.startsAt)} às ${formatTime(item.endsAt)}`;
	}
	return starts
		? `A partir de ${formatTime(item.startsAt)}`
		: `Até ${formatTime(item.endsAt)}`;
}

/** `segunda, 04/01/2027, das 14:00 às 15:30`. */
export function describeWhen(item: Timed): string {
	const first = formatDayWithWeekday(item.startsOn);
	const last = formatDayWithWeekday(item.endsOn);
	if (item.allDay) {
		return item.startsOn === item.endsOn
			? `${first}, dia inteiro`
			: `de ${first} a ${last}`;
	}
	if (item.startsOn === item.endsOn) {
		return `${first}, das ${formatTime(item.startsAt)} às ${formatTime(item.endsAt)}`;
	}
	return `de ${first}, ${formatTime(item.startsAt)}, a ${last}, ${formatTime(item.endsAt)}`;
}

export function describePeriod(from: string, to: string): string {
	return `${formatCivilDate(from)} a ${formatCivilDate(to)}`;
}

/** Encostar não é chocar: um termina às 15:00 e o outro começa às 15:00. */
export function overlaps(
	a: { startsAt: string; endsAt: string },
	b: { startsAt: string; endsAt: string },
): boolean {
	return (
		Date.parse(a.startsAt) < Date.parse(b.endsAt) &&
		Date.parse(b.startsAt) < Date.parse(a.endsAt)
	);
}

export const isToday = (day: string) => day === todayInOffice();
