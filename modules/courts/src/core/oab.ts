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

/**
 * `001053-b`, `MG1053B` e `OAB 1.053-B/MG` são o mesmo registro. O que vem antes dos dígitos é sigla; o que vem
 * depois é a letra do registro, às vezes seguida da sigla do estado.
 */
function parse(number: string, state: string) {
	const [, digits = "", rest = ""] =
		number
			.toUpperCase()
			.replace(/[^\dA-Z]/g, "")
			.match(/^\D*0*(\d+)(.*)$/) ?? [];
	return {
		digits,
		letter: rest.endsWith(state) ? rest.slice(0, -state.length) : rest,
	};
}

/**
 * O DJEN ignora zero à esquerda na busca, então número só com dígitos pede uma consulta. Com letra, a forma
 * gravada é `1234-B`, mas há tribunal que omite a letra, e a busca por `1234` não trouxe `1234-B`.
 */
export function oabQueries(target: {
	number: string;
	state: string;
}): OabQuery[] {
	const { digits, letter } = parse(target.number, target.state);
	if (!letter) return [{ number: digits, optional: false }];
	return [
		{ number: `${digits}-${letter}`, optional: false },
		{ number: `${digits}${letter}`, optional: true },
		{ number: digits, optional: false },
	];
}

/** Compara os registros de mesmos dígitos e estado com o da advogada. Falta de letra não é outra letra. */
function sameDigits(lawyers: readonly NoticeLawyer[], target: OabTarget) {
	const mine = parse(target.number, target.state);
	return lawyers.flatMap(({ name, oabNumber, oabState }) => {
		const state = oabState?.toUpperCase() ?? target.state;
		const other = parse(oabNumber ?? "", state);
		if (state !== target.state || other.digits !== mine.digits) return [];
		const letter =
			other.letter === mine.letter
				? "same"
				: other.letter && mine.letter
					? "different"
					: "absent";
		return [{ name, letter }];
	});
}

export const hasSameOab = (
	lawyers: readonly NoticeLawyer[],
	target: OabTarget,
) => sameDigits(lawyers, target).some(({ letter }) => letter === "same");

/**
 * De quem é a publicação que uma consulta pela OAB trouxe. Na dúvida ela entra, marcada para a pessoa conferir.
 * `other` exige os dois sinais: outra letra e outro nome. `unrelated` nem os dígitos tem.
 */
export function ownership(
	lawyers: readonly NoticeLawyer[],
	target: OabTarget,
): "certain" | "doubtful" | "other" | "unrelated" {
	if (lawyers.length === 0) return "doubtful";
	const found = sameDigits(lawyers, target);
	if (found.length === 0) return "unrelated";
	const expected = nameParts(target.lawyerName ?? "");
	const compared = found.map(({ name, letter }) => {
		const parts = nameParts(name);
		// Só com iniciais, ou sem o nome no cadastro, não dá para comparar.
		const comparable = parts.length > 0 && expected.length > 0;
		return {
			letter,
			otherName: comparable && !parts.some((part) => expected.includes(part)),
		};
	});
	if (compared.some((row) => row.letter === "same" && !row.otherName)) {
		return "certain";
	}
	return compared.every((row) => row.letter === "different" && row.otherName)
		? "other"
		: "doubtful";
}

function nameParts(name: string): string[] {
	return normalized(name)
		.split(" ")
		.filter((part) => part.length > 2 && !["dos", "das"].includes(part));
}
