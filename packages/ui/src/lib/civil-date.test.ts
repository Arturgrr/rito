import { afterEach, expect, test, vi } from "vitest";
import {
	addMonths,
	formatCivilDate,
	formatCivilDateLong,
	isCivilDate,
	maskDate,
	monthGrid,
	parseBrazilianDate,
	todayInOffice,
} from "./civil-date.ts";

afterEach(() => vi.unstubAllEnvs());

test("a data mostrada é a mesma recebida, em qualquer fuso", () => {
	for (const zone of [
		"Pacific/Kiritimati",
		"America/Sao_Paulo",
		"Pacific/Midway",
	]) {
		vi.stubEnv("TZ", zone);
		expect(formatCivilDate("2026-03-01")).toBe("01/03/2026");
		expect(formatCivilDateLong("2026-03-01")).toBe(
			"domingo, 1 de março de 2026",
		);
		expect(monthGrid("2026-03-15")[0]?.[0]).toBe("2026-03-01");
	}
});

test("hoje é o dia do escritório, não o de Londres", () => {
	expect(todayInOffice(new Date("2026-03-10T01:30:00Z"))).toBe("2026-03-09");
});

test("recusa data que não existe", () => {
	expect(isCivilDate("2026-02-29")).toBe(false);
	expect(isCivilDate("2028-02-29")).toBe(true);
	expect(parseBrazilianDate("31/04/2026")).toBeNull();
	expect(parseBrazilianDate("01/04/202")).toBeNull();
	expect(parseBrazilianDate("01/04/2026")).toBe("2026-04-01");
});

test("completa as barras e entende data colada", () => {
	expect(maskDate("010")).toBe("01/0");
	expect(maskDate("01042026")).toBe("01/04/2026");
	expect(maskDate("1/4/2026")).toBe("01/04/2026");
	expect(maskDate("2026-04-01")).toBe("01/04/2026");
	expect(maskDate("abc")).toBe("");
});

test("somar mês não pula fevereiro nem erra a virada do ano", () => {
	expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
	expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
	expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
});

test("a grade do mês começa no domingo e cobre o mês inteiro", () => {
	const weeks = monthGrid("2026-12-10");
	expect(weeks[0]?.[0]).toBe("2026-11-29");
	expect(weeks.at(-1)?.at(-1)).toBe("2027-01-02");
	expect(weeks.every((week) => week.length === 7)).toBe(true);
});
