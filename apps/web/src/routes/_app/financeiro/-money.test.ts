import { describe, expect, it } from "vitest";
import {
	moneyInputValue,
	parsePercent,
	percentOf,
	planInstallments,
	toCents,
} from "./-money.ts";

describe("valor digitado", () => {
	it("aceita o jeito brasileiro e devolve centavos", () => {
		expect(toCents("1.234,56")).toBe(123456);
		expect(toCents("R$ 0,07")).toBe(7);
		expect(toCents("1.234")).toBe(123400);
		expect(toCents("19,9")).toBe(1990);
	});

	it("recusa zero, negativo, formato americano e valor acima do limite", () => {
		for (const text of ["", "0", "-10,00", "1,234.56", "12.34", "1000000001"]) {
			expect(toCents(text)).toBeNull();
		}
	});

	it("preenche o campo com um texto que volta ao mesmo valor", () => {
		for (const cents of [1, 1990, 33334, 123456, 100_000_000_000]) {
			expect(toCents(moneyInputValue(cents))).toBe(cents);
		}
	});
});

describe("percentual", () => {
	it("vira pontos-base sem passar por fração", () => {
		expect(parsePercent("30")).toBe(3000);
		expect(parsePercent("12,5 %")).toBe(1250);
		expect(parsePercent("0,07")).toBe(7);
		expect(parsePercent("100")).toBe(10000);
	});

	it("recusa zero, mais de 100 e ponto no lugar da vírgula", () => {
		for (const text of ["", "0", "100,01", "12.5", "abc"]) {
			expect(parsePercent(text)).toBeNull();
		}
	});

	it("arredonda meio centavo para cima", () => {
		expect(percentOf(5, 1000)).toBe(1);
		expect(percentOf(4, 1000)).toBe(0);
		expect(percentOf(100_000_000_000, 3333)).toBe(33_330_000_000);
	});
});

describe("parcelas previstas", () => {
	it("somam exatamente o total, com a sobra nas primeiras", () => {
		const plan = planInstallments(100_000, 3, "2027-01-10");
		expect(plan.map(({ amountCents }) => amountCents)).toEqual([
			33334, 33333, 33333,
		]);
	});

	it("voltam ao dia 31 depois de fevereiro", () => {
		const plan = planInstallments(300, 3, "2027-01-31");
		expect(plan.map(({ dueOn }) => dueOn)).toEqual([
			"2027-01-31",
			"2027-02-28",
			"2027-03-31",
		]);
	});
});
