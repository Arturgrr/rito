import { addDays } from "@rito/ui/lib/civil-date";
import type { CourtCalendar } from "./-queries.ts";

type Day = CourtCalendar["days"][number];

/** `STF 2027`: os que faltam ou estão pela metade, do ano atual em diante. */
export function incompleteCalendars(
	items: readonly Pick<CourtCalendar, "courtCode" | "year" | "coverage">[],
	currentYear: number,
): string[] {
	return items
		.filter(
			({ year, coverage }) => year >= currentYear && coverage !== "official",
		)
		.map(({ courtCode, year }) => `${courtCode} ${year}`);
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
