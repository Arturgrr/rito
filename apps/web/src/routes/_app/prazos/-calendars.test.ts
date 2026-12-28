import { expect, test } from "vitest";
import {
	calendarNotes,
	groupCalendarDays,
	incompleteCalendars,
} from "./-calendars.ts";

test("aponta só calendário incompleto do ano atual em diante", () => {
	expect(
		incompleteCalendars(
			[
				{ courtCode: "TJMG", year: 2026, coverage: "official", note: null },
				{ courtCode: "TJMG", year: 2027, coverage: "official", note: "Falta." },
				{ courtCode: "STF", year: 2025, coverage: "missing", note: null },
				{ courtCode: "STF", year: 2027, coverage: "missing", note: null },
				{ courtCode: "TRT3", year: 2027, coverage: "partial", note: null },
			],
			2026,
		),
	).toEqual(["TJMG 2027", "STF 2027", "TRT3 2027"]);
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

test("a conta mostra a ressalva só do tribunal e dos anos que ela usou", () => {
	const items = [
		{ courtCode: "TJMG", year: 2026, note: null },
		{ courtCode: "TJMG", year: 2027, note: "Falta a portaria." },
		{ courtCode: "STF", year: 2027, note: "Outra." },
	];
	const notes = (from: string, to: string) =>
		calendarNotes(items, { courtCode: "TJMG", from, to });
	expect(notes("2026-12-10", "2027-02-01")).toEqual(["Falta a portaria."]);
	expect(notes("2026-03-10", "2026-04-01")).toEqual([]);
});
