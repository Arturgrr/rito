import { expect, test } from "vitest";
import {
	maskCnj,
	maskCnpj,
	maskCpf,
	maskPhone,
	maskWhileTyping,
	normalizeTime,
} from "./masks.ts";

test("a pontuação aparece enquanto se digita", () => {
	expect(maskCpf("5299")).toBe("529.9");
	expect(maskCpf("52998224725")).toBe("529.982.247-25");
	expect(maskCnpj("12abc34501de35")).toBe("12.ABC.345/01DE-35");
	expect(maskPhone("3133334444")).toBe("(31) 3333-4444");
	expect(maskPhone("(31) 9333-34444")).toBe("(31) 93333-4444");
	expect(maskCnj("Processo nº 50012345620268130024")).toBe(
		"5001234-56.2026.8.13.0024",
	);
});

test("dígito a mais não some calado", () => {
	expect(maskCpf("529982247250")).toBe("529982247250");
	expect(maskCnj("500123456202681300249")).toBe("500123456202681300249");
});

test("telefone de fora do padrão fica como foi digitado", () => {
	expect(maskPhone("+351 912 345 678")).toBe("+351 912 345 678");
	expect(maskPhone("0800 123 4567")).toBe("0800 123 4567");
	expect(maskPhone("3133334444 ramal 2")).toBe("3133334444 ramal 2");
});

test("correção no meio e apagar não são refeitos pela máscara", () => {
	expect(maskWhileTyping("529.982", "529.98", maskCpf)).toBe("529.98");
	expect(maskWhileTyping("529.982", "52x9.982", maskCpf)).toBe("52x9.982");
	expect(maskWhileTyping("529", "5299", maskCpf)).toBe("529.9");
});

test("hora digitada de qualquer jeito", () => {
	expect(normalizeTime("9")).toBe("09:00");
	expect(normalizeTime("930")).toBe("09:30");
	expect(normalizeTime("1430")).toBe("14:30");
	expect(normalizeTime("14h30")).toBe("14:30");
	expect(normalizeTime("14h")).toBe("14:00");
	expect(normalizeTime("14:30")).toBe("14:30");
	expect(normalizeTime("25:00")).toBe("25:00");
	expect(normalizeTime("às duas")).toBe("às duas");
});
