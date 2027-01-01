/** `ok`, ou o que dizer à pessoa. Quem decide é a API; aqui é só para avisar antes do envio. */
export type CnjCheck =
	"incomplete" | "ok" | "wrong_digit" | "too_long" | "unknown_court";

/** Confere os dígitos verificadores (Resolução CNJ 65/2008, módulo 97) sem esperar o envio. */
export function checkCnj(text: string): CnjCheck {
	const digits = text.replace(/\D/g, "");
	if (digits.length < 20) return "incomplete";
	if (digits.length > 20) return "too_long";
	// O dígito verificador (posições 8 e 9) vai para o fim; o número inteiro dividido por 97 dá resto 1.
	const reordered = `${digits.slice(0, 7)}${digits.slice(9)}${digits.slice(7, 9)}`;
	if (BigInt(reordered) % 97n !== 1n) return "wrong_digit";
	return courtOfCnj(digits) ? "ok" : "unknown_court";
}

/** Ordem do CNJ para a Justiça Estadual e a Eleitoral: 01 é o Acre, 27 é o Tocantins (Resolução 65/2008). */
const STATES =
	"AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SE SP TO".split(
		" ",
	);
const STATE_MILITARY: Record<number, string> = {
	13: "TJMMG",
	21: "TJMRS",
	26: "TJMSP",
};

/** Sigla do tribunal escrita no próprio número: o 14º dígito é o ramo da Justiça e os dois seguintes, o tribunal. */
export function courtOfCnj(text: string): string | null {
	const digits = text.replace(/\D/g, "");
	if (digits.length !== 20) return null;
	const branch = Number(digits[13]);
	const court = Number(digits.slice(14, 16));
	const state = STATES[court - 1];
	switch (branch) {
		case 1:
			return court === 0 ? "STF" : null;
		case 2:
			return court === 0 ? "CNJ" : null;
		case 3:
			return court === 0 ? "STJ" : null;
		case 4:
			if (court === 90) return "CJF";
			return court >= 1 && court <= 6 ? `TRF${court}` : null;
		case 5:
			if (court === 0) return "TST";
			if (court === 90) return "CSJT";
			return court <= 24 ? `TRT${court}` : null;
		case 6:
			if (court === 0) return "TSE";
			return state ? `TRE${state}` : null;
		case 7:
			return court <= 12 ? "STM" : null;
		case 8:
			if (state === "DF") return "TJDFT";
			return state ? `TJ${state}` : null;
		case 9:
			return STATE_MILITARY[court] ?? null;
		default:
			return null;
	}
}

export const CNJ_MESSAGE: Record<Exclude<CnjCheck, "ok">, string> = {
	incomplete: "O número do processo tem 20 dígitos. Falta uma parte.",
	too_long: "O número do processo tem 20 dígitos. Este tem mais.",
	wrong_digit: "Este número não existe. Confira os dígitos digitados.",
	unknown_court:
		"Este número não é de nenhum tribunal. Confira os dígitos digitados.",
};
