import { expect, test } from "vitest";
import {
	compactDocument,
	hideDocumentsIn,
	isValidCnpj,
	isValidCpf,
	maskDocument,
} from "./brazilian-documents.ts";

test("CPF: confere os dois dígitos e recusa sequência repetida", () => {
	expect(isValidCpf("12345678909")).toBe(true);
	expect(isValidCpf("52998224725")).toBe(true);
	expect(isValidCpf("12345678900")).toBe(false);
	expect(isValidCpf("12345678919")).toBe(false);
	expect(isValidCpf("11111111111")).toBe(false);
	expect(isValidCpf("1234567890")).toBe(false);
});

test("CNPJ: aceita o numérico e o alfanumérico novo", () => {
	expect(isValidCnpj("11222333000181")).toBe(true);
	expect(isValidCnpj("11222333000182")).toBe(false);
	expect(isValidCnpj("00000000000000")).toBe(false);
	// Exemplo publicado pela Receita Federal.
	expect(isValidCnpj(compactDocument("12.abc.345/01de-35"))).toBe(true);
	expect(isValidCnpj("12ABC34501DE36")).toBe(false);
	expect(isValidCnpj("12ABC34501DEA5")).toBe(false);
});

test("a máscara nunca mostra o documento inteiro", () => {
	expect(maskDocument("12345678909")).toBe("***.456.789-**");
	expect(maskDocument("12ABC34501DE35")).toBe("**.ABC.345/****-**");
});

test("esconde documento no meio do texto e preserva número de processo", () => {
	expect(hideDocumentsIn("JOAO DA SILVA 12345678909")).toBe(
		"JOAO DA SILVA [CPF oculto]",
	);
	expect(hideDocumentsIn("CPF 123.456.789-09, sócio")).toBe(
		"CPF [CPF oculto], sócio",
	);
	expect(hideDocumentsIn("CNPJ 12.ABC.345/01DE-35 e 11222333000181")).toBe(
		"CNPJ [CNPJ oculto] e [CNPJ oculto]",
	);
	const process = "0000832-35.2018.4.01.3202 e 00008323520184013202";
	expect(hideDocumentsIn(process)).toBe(process);
});
