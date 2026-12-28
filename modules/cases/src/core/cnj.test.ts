import { courtCode } from "@rito/contracts";
import { expect, test } from "vitest";
import { parseCnjNumber } from "./cnj.ts";

/** Monta um número com o dígito verificador certo, para testar o tribunal. */
function numberFor(segment: number, court: string): string {
	const tail = `2024${segment}${court}0001`;
	const digits = 98n - (BigInt(`1234567${tail}00`) % 97n);
	return `1234567${String(digits).padStart(2, "0")}${tail}`;
}

test("aceita número real com ou sem pontuação", () => {
	// Exemplo da documentação pública do DataJud.
	const expected = { number: "00008323520184013202", courtCode: "TRF1" };
	expect(parseCnjNumber("0000832-35.2018.4.01.3202")).toEqual(expected);
	expect(parseCnjNumber(" 00008323520184013202 ")).toEqual(expected);
});

test.each([
	["dígito verificador trocado", "0000832-36.2018.4.01.3202"],
	["dois algarismos invertidos", "0000823-35.2018.4.01.3202"],
	["ano trocado", "0000832-35.2019.4.01.3202"],
	["algarismo a menos", "0000832-35.2018.4.01.320"],
	["letra no meio", "0000832-35.2018.4.01.3202a"],
	["vazio", ""],
	["segmento inexistente", numberFor(0, "01")],
	["tribunal estadual inexistente", numberFor(8, "28")],
	["tribunal estadual 00", numberFor(8, "00")],
	["TRF inexistente", numberFor(4, "07")],
	["TRT inexistente", numberFor(5, "25")],
	["estado sem Justiça Militar própria", numberFor(9, "19")],
])("recusa %s", (_reason, value) => {
	expect(() => parseCnjNumber(value)).toThrow(
		expect.objectContaining({ code: "invalid_input" }),
	);
});

test.each([
	[1, "00", "STF"],
	[2, "00", "CNJ"],
	[3, "00", "STJ"],
	[4, "06", "TRF6"],
	[4, "90", "CJF"],
	[5, "00", "TST"],
	[5, "03", "TRT3"],
	[5, "24", "TRT24"],
	[5, "90", "CSJT"],
	[6, "00", "TSE"],
	[6, "13", "TREMG"],
	[7, "00", "STM"],
	[7, "04", "STM"],
	[8, "01", "TJAC"],
	[8, "07", "TJDFT"],
	[8, "13", "TJMG"],
	[8, "25", "TJSE"],
	[8, "26", "TJSP"],
	[8, "27", "TJTO"],
	[9, "13", "TJMMG"],
	[9, "21", "TJMRS"],
	[9, "26", "TJMSP"],
])("segmento %i, tribunal %s é %s", (segment, court, expected) => {
	const parsed = parseCnjNumber(numberFor(segment, court));
	expect(parsed.courtCode).toBe(expected);
	expect(courtCode.safeParse(parsed.courtCode).success).toBe(true);
});
