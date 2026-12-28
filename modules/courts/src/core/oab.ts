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
	/** Este número também pode ser de outra pessoa: só vale resultado com nome parecido. */
	mustMatchName: boolean;
}

/**
 * O DJEN compara o número exatamente como o tribunal gravou. Com letra, a forma comum é `1234-B`, mas há
 * tribunal que omite a letra, e aí `1234` pode ser outro advogado. Número curto pode vir com zeros.
 */
export function oabQueries(number: string): OabQuery[] {
	const [, digits = number, letter = ""] = /^(\d+)([A-Z]?)$/.exec(number) ?? [];
	if (letter) {
		return [
			{ number: `${digits}-${letter}`, mustMatchName: false },
			{ number: `${digits}${letter}`, mustMatchName: false },
			{ number: digits, mustMatchName: true },
		];
	}
	const padded = digits.padStart(6, "0");
	return [
		{ number: digits, mustMatchName: false },
		...(padded === digits ? [] : [{ number: padded, mustMatchName: false }]),
	];
}

/** Basta um nome ou sobrenome em comum: na dúvida, a publicação entra. */
export function mentionsLawyer(
	lawyers: readonly NoticeLawyer[],
	target: OabTarget,
	queried: string,
): boolean {
	if (!target.lawyerName) return true;
	const expected = nameParts(target.lawyerName);
	const sameNumber = lawyers.filter(
		(lawyer) =>
			lawyer.oabState === target.state && lawyer.oabNumber === queried,
	);
	if (sameNumber.length === 0) return true;
	return sameNumber.some((lawyer) =>
		nameParts(lawyer.name).some((part) => expected.includes(part)),
	);
}

function nameParts(name: string): string[] {
	return normalized(name)
		.split(" ")
		.filter((part) => part.length > 2 && !["dos", "das"].includes(part));
}
