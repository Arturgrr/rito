import { describe, expect, test } from "vitest";
import {
	countingCalendar,
	describeAlternative,
	describeTerm,
	explainMissingCalculation,
	groupSkipped,
} from "./-calculation.ts";
import type { Computation } from "./-queries.ts";

const day = (date: string, reason: string) => ({ date, reason });

describe("dias que não contaram", () => {
	test("junta dias seguidos com o mesmo motivo", () => {
		expect(
			groupSkipped([
				day("2026-12-22", "recesso"),
				day("2026-12-21", "recesso"),
				day("2026-12-25", "Natal"),
			]).ranges,
		).toEqual([
			{ from: "2026-12-21", to: "2026-12-22", reason: "recesso" },
			{ from: "2026-12-25", to: "2026-12-25", reason: "Natal" },
		]);
	});

	test("fim de semana no meio da suspensão faz parte dela; os outros ficam à parte", () => {
		expect(
			groupSkipped([
				day("2027-01-08", "suspensão"),
				day("2027-01-09", "sábado"),
				day("2027-01-10", "domingo"),
				day("2027-01-11", "suspensão"),
				day("2027-01-16", "sábado"),
			]),
		).toEqual({
			ranges: [{ from: "2027-01-08", to: "2027-01-11", reason: "suspensão" }],
			weekends: ["2027-01-16"],
		});
	});

	test("não junta por cima de um dia que contou", () => {
		expect(
			groupSkipped([day("2027-03-01", "greve"), day("2027-03-03", "greve")])
				.ranges,
		).toHaveLength(2);
	});
});

describe("calendário da conta", () => {
	const result: Computation = {
		publishedOn: "2027-03-03",
		startsOn: "2027-03-04",
		dueOn: "2027-03-08",
		officialCalendar: true,
		alternative: null,
		warnings: [],
		skipped: [day("2027-03-06", "sábado"), day("2027-03-07", "domingo")],
	};

	test("numera só os dias que contaram e marca publicação e vencimento", () => {
		const days = countingCalendar(result, 3)
			?.flatMap(({ weeks }) => weeks.flat())
			.filter((item) => item !== null);
		const find = (date: string) => days?.find((item) => item.date === date);
		expect(find("2027-03-03")).toMatchObject({
			number: null,
			mark: "published",
		});
		expect(find("2027-03-04")).toMatchObject({ number: 1 });
		expect(find("2027-03-06")).toMatchObject({
			number: null,
			skipped: "sábado",
		});
		expect(find("2027-03-08")).toMatchObject({ number: 3, mark: "due" });
	});

	test("não mostra nada se a numeração não fecha com o prazo", () => {
		expect(countingCalendar(result, 4)).toBeNull();
	});

	test("não mostra prazo longo demais", () => {
		expect(countingCalendar({ ...result, dueOn: "2028-03-08" }, 3)).toBeNull();
	});
});

test.each([
	[{ days: 15, counting: "business_days" as const }, "15 dias úteis"],
	[{ days: 1, counting: "business_days" as const }, "1 dia útil"],
	[{ days: 1, counting: "calendar_days" as const }, "1 dia corrido"],
	[
		{ days: 15, counting: "business_days" as const, doubled: true },
		"30 dias úteis (15 em dobro)",
	],
])("prazo por extenso", (term, text) => {
	expect(describeTerm(term)).toBe(text);
});

describe("a outra data possível", () => {
	const dueOn = "2027-01-20";
	test("diz a contagem que levaria a ela", () => {
		expect(
			describeAlternative(
				{ dueOn, counting: "calendar_days", recess: "runs" },
				"2027-02-11",
				{ counting: "business_days" },
			),
		).toBe(
			"Se a contagem fosse em dias corridos, venceria antes, em 20/01/2027.",
		);
	});

	test("se a contagem é a mesma, o que muda é o recesso", () => {
		const text = (recess: "runs" | "suspends") =>
			describeAlternative(
				{ dueOn, counting: "business_days", recess },
				"2027-01-10",
				{ counting: "business_days" },
			);
		expect(text("runs")).toContain("sem parar no recesso");
		expect(text("suspends")).toContain("fosse parando no recesso");
	});
});

test("prazo sem conta de dias explica de onde veio a data", () => {
	const explain = (
		basis: Parameters<typeof explainMissingCalculation>[0]["basis"],
		computedDueOn: string | null = "2027-01-05",
	) => explainMissingCalculation({ basis, computedDueOn, dueOn: "2027-01-05" });
	expect(explain("provisional")).toContain("mais cedo possível");
	expect(explain("hours")).toContain("em horas");
	expect(explain("notice")).toContain("escrita na publicação");
	expect(explain("typed", null)).toContain("não veio de uma conta");
	expect(explain("provisional", "2027-01-04")).toContain(
		"escolhida por uma pessoa",
	);
});
