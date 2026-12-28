import { expect, test } from "vitest";
import {
	formatBasisPoints,
	formatCents,
	MAX_CENTS,
	percentOf,
	splitCents,
} from "./money.ts";
import { addMonths, monthBounds } from "./months.ts";

test("dividir em parcelas nunca perde nem inventa centavo", () => {
	expect(splitCents(10_000, 3)).toEqual([3334, 3333, 3333]);
	expect(splitCents(5, 4)).toEqual([2, 1, 1, 1]);
	for (const total of [1_000, 99_999, 123_457, MAX_CENTS, MAX_CENTS - 1]) {
		for (let count = 1; count <= 120; count += 1) {
			const parts = splitCents(total, count);
			expect(parts).toHaveLength(count);
			expect(parts.reduce((sum, part) => sum + part, 0)).toBe(total);
			expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
		}
	}
});

test("percentual é exato mesmo onde ponto flutuante erra", () => {
	expect(percentOf(100_000, 3000)).toBe(30_000);
	// Com `number`, 1,15 × 100 dá 114,99999999999999.
	expect(percentOf(115, 10_000)).toBe(115);
	expect(percentOf(1, 5_000)).toBe(1);
	expect(percentOf(1, 4_999)).toBe(0);
	expect(percentOf(333, 3_333)).toBe(111);
	expect(percentOf(MAX_CENTS - 1, 9_999)).toBe(99_989_999_999);
});

test("mostra dinheiro e percentual do jeito brasileiro", () => {
	expect(formatCents(0)).toBe("R$ 0,00");
	expect(formatCents(7)).toBe("R$ 0,07");
	expect(formatCents(123_456_789)).toBe("R$ 1.234.567,89");
	expect(formatBasisPoints(3000)).toBe("30%");
	expect(formatBasisPoints(1250)).toBe("12,5%");
	expect(formatBasisPoints(33)).toBe("0,33%");
});

test("vencimento no dia 31 usa o último dia do mês curto e depois volta", () => {
	const dates = [0, 1, 2, 3, 12, 13].map((n) => addMonths("2027-01-31", n));
	expect(dates).toEqual([
		"2027-01-31",
		"2027-02-28",
		"2027-03-31",
		"2027-04-30",
		"2028-01-31",
		"2028-02-29",
	]);
	expect(addMonths("2026-11-15", 2)).toBe("2027-01-15");
	expect(addMonths("2026-01-31", -11)).toBe("2025-02-28");
	expect(monthBounds("2028-02")).toEqual({
		first: "2028-02-01",
		last: "2028-02-29",
	});
});
