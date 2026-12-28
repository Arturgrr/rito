import type { NoticeLawyer } from "../persistence/schema.ts";
import { normalized } from "./plain-text.ts";

export const oabKey = (oab: { state: string; number: string }) =>
	`${oab.state}:${oab.number}`;

export interface OabTarget {
	state: string;
	number: string;
	lawyerName: string | null;
}

export interface OabQuery {
	number: string;
	/** Só mais uma grafia possível: se o DJEN não a aceitar, as outras bastam. */
	optional: boolean;
}

/** `001053-b` e `1053B` são o mesmo registro. */
const compact = (number: string) =>
	number
		.toUpperCase()
		.replace(/[^\dA-Z]/g, "")
		.replace(/^0+/, "");
const digitsOf = (number: string) => compact(number).replace(/\D/g, "");

/**
 * O DJEN ignora zero à esquerda na busca, então número só com dígitos pede uma consulta. Com letra, a forma
 * gravada é `1234-B`, mas há tribunal que omite a letra, e a busca por `1234` não trouxe `1234-B`.
 */
export function oabQueries(number: string): OabQuery[] {
	const digits = digitsOf(number);
	const letter = compact(number).slice(digits.length);
	if (!letter) return [{ number: digits, optional: false }];
	return [
		{ number: `${digits}-${letter}`, optional: false },
		{ number: `${digits}${letter}`, optional: true },
		{ number: digits, optional: false },
	];
}

/**
 * De quem é a publicação. `homonym` tem os mesmos dígitos, mas letra diferente ou ausente e nome sem nada em
 * comum: é de outro registro. `unrelated` nem os dígitos tem. Sem advogado informado, vale como nossa.
 */
export function ownership(
	lawyers: readonly NoticeLawyer[],
	target: OabTarget,
): "exact" | "likely" | "homonym" | "unrelated" {
	if (lawyers.length === 0) return "likely";
	const sameDigits = lawyers.filter(
		({ oabState, oabNumber }) =>
			oabState?.toUpperCase() === target.state &&
			digitsOf(oabNumber ?? "") === digitsOf(target.number),
	);
	if (sameDigits.length === 0) return "unrelated";
	const exact = sameDigits.some(
		({ oabNumber }) => compact(oabNumber ?? "") === compact(target.number),
	);
	if (exact) return "exact";
	if (!target.lawyerName) return "likely";
	// Basta um nome ou sobrenome em comum: na dúvida, a publicação entra.
	const expected = nameParts(target.lawyerName);
	const similar = sameDigits.some(({ name }) =>
		nameParts(name).some((part) => expected.includes(part)),
	);
	return similar ? "likely" : "homonym";
}

function nameParts(name: string): string[] {
	return normalized(name)
		.split(" ")
		.filter((part) => part.length > 2 && !["dos", "das"].includes(part));
}
