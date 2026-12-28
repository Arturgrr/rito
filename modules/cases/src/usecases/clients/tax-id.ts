import type { ClientSummary } from "@rito/contracts";
import { z } from "zod";

const CNPJ_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/** Tira a pontuação e passa para maiúsculas: é assim que o documento é guardado e comparado. */
export const compactTaxId = (value: string) =>
	value.toUpperCase().replace(/[^0-9A-Z]/g, "");

export function isValidCpf(cpf: string): boolean {
	if (!/^\d{11}$/.test(cpf) || /^(\d)\1+$/.test(cpf)) return false;
	return [9, 10].every((length) => {
		const sum = weightedSum(cpf.slice(0, length), (i) => length + 1 - i);
		return ((sum * 10) % 11) % 10 === Number(cpf[length]);
	});
}

/** Aceita o CNPJ só com números e o alfanumérico (IN RFB 2.229/2024): a letra vale o código ASCII menos 48. */
export function isValidCnpj(cnpj: string): boolean {
	if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || /^(.)\1+$/.test(cnpj)) return false;
	return [12, 13].every((length) => {
		const weights = CNPJ_WEIGHTS.slice(-length);
		const rest =
			weightedSum(cnpj.slice(0, length), (i) => weights[i] ?? 0) % 11;
		return (rest < 2 ? 0 : 11 - rest) === Number(cnpj[length]);
	});
}

function weightedSum(text: string, weight: (index: number) => number): number {
	return [...text].reduce(
		(sum, char, index) => sum + (char.charCodeAt(0) - 48) * weight(index),
		0,
	);
}

/** Confere o CPF ou CNPJ, com ou sem pontuação, e devolve do jeito que é guardado. */
export const taxIdSchema = {
	person: z
		.string()
		.transform(compactTaxId)
		.refine(isValidCpf, "CPF inválido. Confira os números."),
	company: z
		.string()
		.transform(compactTaxId)
		.refine(isValidCnpj, "CNPJ inválido. Confira os números e letras."),
} satisfies Record<ClientSummary["kind"], z.ZodType<string>>;

/** Mostra só o miolo, como os portais públicos fazem: dá para reconhecer, não dá para usar. */
export function maskTaxId(document: string): string {
	return document.length === 11
		? `***.${document.slice(3, 6)}.${document.slice(6, 9)}-**`
		: `**.${document.slice(2, 5)}.${document.slice(5, 8)}/****-**`;
}
