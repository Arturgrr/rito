import { describe, expect, test } from "vitest";
import {
	daysBetween,
	describeDue,
	describeInstant,
	formatDayWithWeekday,
} from "./relative-date.ts";

describe("datas em relação a hoje", () => {
	test("conta dias de calendário, inclusive na virada do ano", () => {
		expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
		expect(daysBetween("2027-01-01", "2026-12-31")).toBe(-1);
	});

	test.each([
		["2027-01-04", "vence hoje"],
		["2027-01-05", "vence amanhã"],
		["2027-01-12", "vence em 8 dias"],
		["2027-01-03", "venceu ontem"],
		["2026-12-31", "venceu há 4 dias"],
	])("prazo de %s: %s", (dueOn, text) => {
		expect(describeDue(dueOn, "2027-01-04")).toBe(text);
	});

	test("mostra o dia da semana certo", () => {
		expect(formatDayWithWeekday("2027-01-04")).toBe("segunda, 04/01/2027");
		expect(formatDayWithWeekday("2027-01-09")).toBe("sábado, 09/01/2027");
	});

	test("instante usa o dia do escritório, não o de Londres", () => {
		// 23:30 de sexta em Brasília já é sábado em UTC.
		const now = new Date("2027-01-09T02:30:00Z");
		expect(describeInstant("2027-01-09T00:15:00Z", now)).toBe("hoje às 21:15");
		expect(describeInstant("2027-01-08T02:59:00Z", now)).toBe("ontem às 23:59");
		expect(describeInstant("2027-01-02T12:00:00Z", now)).toBe(
			"em 02/01/2027 às 09:00",
		);
	});
});
