import { describe, expect, it } from "vitest";
import { type AgreementValues, agreementValues, termsOf } from "./-terms.ts";

const values: AgreementValues = {
	client: { value: "cliente", label: "Cliente fictício" },
	legalCase: null,
	description: "Ação de cobrança",
	notes: "",
	kind: "installments",
	amount: "1.000,00",
	count: "3",
	percent: "",
	firstDueOn: "2027-01-31",
	endsOn: "",
};

const errorsOf = (change: Partial<AgreementValues>) => {
	const result = agreementValues.safeParse({ ...values, ...change });
	return result.success ? [] : result.error.issues.map(({ path }) => path[0]);
};

describe("contrato de honorários", () => {
	it("vira o corpo da API em centavos inteiros", () => {
		expect(errorsOf({})).toEqual([]);
		expect(termsOf(values)).toEqual({
			kind: "installments",
			amountCents: 100_000,
			count: 3,
			firstDueOn: "2027-01-31",
		});
		expect(
			termsOf({ ...values, kind: "success_fee", percent: "12,5" }),
		).toEqual({ kind: "success_fee", successFeeBps: 1250 });
	});

	it("não reclama de campo que o tipo escolhido não mostra", () => {
		expect(
			errorsOf({
				kind: "success_fee",
				percent: "30",
				amount: "",
				count: "",
				firstDueOn: "",
			}),
		).toEqual([]);
		expect(errorsOf({ kind: "fixed", count: "" })).toEqual([]);
	});

	it("aponta cada campo que falta", () => {
		expect(
			errorsOf({ client: null, amount: "10.5", count: "1", firstDueOn: "" }),
		).toEqual(["client", "amount", "firstDueOn", "count"]);
		expect(errorsOf({ kind: "monthly", endsOn: "2027-01-01" })).toEqual([
			"endsOn",
		]);
		expect(errorsOf({ amount: "0,02" })).toEqual(["amount"]);
	});
});
