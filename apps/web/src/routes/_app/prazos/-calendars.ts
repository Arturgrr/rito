import { addDays } from "@rito/ui/lib/civil-date";
import type { CourtCalendar } from "./-queries.ts";

type Day = CourtCalendar["days"][number];

/**
 * Situação para mostrar. Calendário oficial com ressalva ainda pode ganhar dias (a portaria do ano, por
 * exemplo): não está completo.
 */
export const coverageOf = ({
	coverage,
	note,
}: Pick<CourtCalendar, "coverage" | "note">): CourtCalendar["coverage"] =>
	coverage === "official" && note ? "partial" : coverage;

/** `STF 2027`: os que faltam ou estão pela metade, do ano atual em diante. */
export function incompleteCalendars(
	items: readonly Pick<
		CourtCalendar,
		"courtCode" | "year" | "coverage" | "note"
	>[],
	currentYear: number,
): string[] {
	return items
		.filter(
			(item) => item.year >= currentYear && coverageOf(item) !== "official",
		)
		.map(({ courtCode, year }) => `${courtCode} ${year}`);
}

/** Ressalvas dos calendários que entraram em uma conta. */
export function calendarNotes(
	items: readonly Pick<CourtCalendar, "courtCode" | "year" | "note">[],
	used: { courtCode: string; from: string; to: string },
): string[] {
	return items.flatMap(({ courtCode, year, note }) =>
		note &&
		courtCode === used.courtCode &&
		year >= Number(used.from.slice(0, 4)) &&
		year <= Number(used.to.slice(0, 4))
			? note
			: [],
	);
}

/** Junta dias seguidos do mesmo feriado ou recesso. */
export function groupCalendarDays(days: readonly Day[]) {
	const groups: {
		from: string;
		to: string;
		name: string;
		kind: Day["kind"];
	}[] = [];
	for (const { date, name, kind } of [...days].sort((a, b) =>
		a.date.localeCompare(b.date),
	)) {
		const last = groups.find(
			(group) =>
				group.name === name &&
				group.kind === kind &&
				addDays(group.to, 1) === date,
		);
		if (last) last.to = date;
		else groups.push({ from: date, to: date, name, kind });
	}
	return groups;
}
