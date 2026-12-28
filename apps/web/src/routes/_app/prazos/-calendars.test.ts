import { expect, test } from "vitest";
import { groupCalendarDays, incompleteCalendars } from "./-calendars.ts";

test("aponta só calendário incompleto do ano atual em diante", () => {
	expect(
		incompleteCalendars(
			[
				{ courtCode: "TJMG", year: 2026, coverage: "official" },
				{ courtCode: "STF", year: 2025, coverage: "missing" },
				{ courtCode: "STF", year: 2027, coverage: "missing" },
				{ courtCode: "TRT3", year: 2027, coverage: "partial" },
			],
			2026,
		),
	).toEqual(["STF 2027", "TRT3 2027"]);
});

test("junta dias seguidos do mesmo feriado e separa os outros", () => {
	const day = (date: string, name: string) => ({
		date,
		name,
		kind: "closed" as const,
	});
	const groups = groupCalendarDays([
		day("2027-02-09", "Carnaval"),
		day("2027-02-08", "Carnaval"),
		day("2027-04-21", "Tiradentes"),
	]);
	expect(groups.map(({ from, to, name }) => [from, to, name])).toEqual([
		["2027-02-08", "2027-02-09", "Carnaval"],
		["2027-04-21", "2027-04-21", "Tiradentes"],
	]);
});
