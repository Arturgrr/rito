import { describe, expect, test } from "vitest";
import {
	changedFields,
	type DeadlineFields,
	deadlineFields,
	EMPTY_CALCULATION,
	fromCalculation,
	toCalculationInput,
} from "./-deadline-values.ts";

const court = { value: "TJMG", label: "TJMG" };
const calculation = {
	...EMPTY_CALCULATION,
	court,
	baseOn: "2027-03-01",
	days: "15",
};
const values: DeadlineFields = {
	...calculation,
	title: "Contestação",
	case: null,
	mode: "calculate",
	otherDate: false,
	dueOn: "",
	notes: "",
	reason: "",
};
const problems = (changes: Partial<DeadlineFields>) =>
	deadlineFields
		.safeParse({ ...values, ...changes })
		.error?.issues.map(({ path }) => path.join("."));

describe("o que vai para a conta", () => {
	test("manda só o que foi preenchido", () => {
		expect(toCalculationInput(calculation)).toEqual({
			courtCode: "TJMG",
			availableOn: "2027-03-01",
			days: 15,
			counting: "business_days",
			doubled: false,
		});
	});

	test("usa a data de publicação quando é essa a que a pessoa tem", () => {
		const input = toCalculationInput({ ...calculation, basis: "publishedOn" });
		expect(input).toMatchObject({ publishedOn: "2027-03-01" });
		expect(input).not.toHaveProperty("availableOn");
	});

	test.each([
		{ court: null },
		{ counting: "" as const },
		{ days: "" },
		{ days: "0" },
		{ days: "1,5" },
		{ days: "-3" },
		{ days: "3651" },
		{ baseOn: "" },
		{ baseOn: "2027-02-30" },
	])("espera quando falta ou está errado: %j", (change) => {
		expect(toCalculationInput({ ...calculation, ...change })).toBeNull();
	});

	test("refazer uma conta salva dá a mesma conta", () => {
		const saved = {
			courtCode: "TJMG",
			availableOn: null,
			publishedOn: "2027-03-02",
			days: 5,
			counting: "calendar_days" as const,
			doubled: true,
			recess: "runs" as const,
			locality: "Betim",
		};
		expect(toCalculationInput(fromCalculation(saved, court))).toEqual({
			courtCode: "TJMG",
			publishedOn: "2027-03-02",
			days: 5,
			counting: "calendar_days",
			doubled: true,
			recess: "runs",
			locality: "Betim",
		});
	});
});

describe("o que impede de salvar", () => {
	test("com a conta completa, nada", () => {
		expect(problems({})).toBeUndefined();
	});

	test("na conta, faltar tribunal, data ou dias", () => {
		expect(problems({ court: null, baseOn: "", days: "" })).toEqual([
			"court",
			"baseOn",
			"days",
		]);
	});

	test("digitando a data, só ela é exigida", () => {
		const typed = { mode: "date", court: null, baseOn: "", days: "" } as const;
		expect(problems({ ...typed, dueOn: "2027-02-30" })).toEqual(["dueOn"]);
		expect(problems({ ...typed, dueOn: "2027-02-26" })).toBeUndefined();
	});

	test("data diferente da calculada precisa ser preenchida", () => {
		expect(problems({ otherDate: true })).toEqual(["dueOn"]);
	});

	test("mantendo a data, a conta não é conferida", () => {
		expect(problems({ mode: "keep", days: "" })).toBeUndefined();
	});
});

test("ao salvar, manda só o que a pessoa mudou, para não desfazer mudança de outra", () => {
	const initial: DeadlineFields = {
		...values,
		mode: "keep",
		notes: "Antigas",
		case: { value: "caso", label: "Silva" },
	};
	const same = {
		title: "Contestação",
		notes: "Antigas",
		caseId: "caso",
		reason: null,
	};
	expect(changedFields(initial, same)).toEqual({});
	expect(
		changedFields(initial, { ...same, notes: null, dueOn: "2027-03-10" }),
	).toEqual({ notes: null, dueOn: "2027-03-10" });
});
