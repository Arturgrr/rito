import { today } from "@rito/module-kit";
import { courtYear, courtYears, trackedCourts } from "./calendars/index.ts";

/** Mostra o que falta: todo tribunal acompanhado aparece no ano atual e no próximo, com ou sem calendário. */
export class ListCourtCalendarsUseCase {
	execute() {
		const current = Number(today().slice(0, 4));
		const years = new Set([
			current,
			current + 1,
			...courtYears.map((entry) => entry.year),
		]);
		return trackedCourts.flatMap((courtCode) =>
			[...years].sort().map((year) => {
				const entry = courtYear(courtCode, year);
				return {
					courtCode,
					year,
					coverage: entry?.coverage ?? ("missing" as const),
					capturedOn: entry?.capturedOn ?? null,
					note: entry?.note ?? null,
					sources: entry?.sources ?? [],
					days: [...(entry?.days ?? [])].sort((a, b) =>
						a.date.localeCompare(b.date),
					),
				};
			}),
		);
	}
}
