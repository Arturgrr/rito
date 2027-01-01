import type { CivilDate } from "@rito/module-kit";
import { stj, trf6 } from "./federal.ts";
import { trt3, tst } from "./labor.ts";
import { tjmg } from "./tjmg.ts";
import type { CalendarDay, CourtYear } from "./types.ts";

/** Tribunais que o escritório usa. O STF está na lista, mas sem calendário capturado. */
export const trackedCourts = [
	"TJMG",
	"TRT3",
	"TRF6",
	"STJ",
	"TST",
	"STF",
] as const;

export const courtYears: readonly CourtYear[] = [
	...tjmg,
	...trt3,
	...trf6,
	...stj,
	...tst,
];

const byKey = new Map(
	courtYears.map((entry) => [`${entry.courtCode}:${entry.year}`, entry]),
);
const dayIndex = new Map<string, CalendarDay[]>();
for (const entry of courtYears) {
	for (const day of entry.days) {
		const key = `${entry.courtCode}:${day.date}`;
		dayIndex.set(key, [...(dayIndex.get(key) ?? []), day]);
	}
}

export function courtYear(
	courtCode: string,
	year: number,
): CourtYear | undefined {
	return byKey.get(`${courtCode}:${year}`);
}

export function courtDays(courtCode: string, date: CivilDate): CalendarDay[] {
	return dayIndex.get(`${courtCode}:${date}`) ?? [];
}
