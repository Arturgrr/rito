/** `ok`, ou o que dizer à pessoa. O tribunal quem descobre, e confere, é a API. */
export type CnjCheck = "incomplete" | "ok" | "wrong_digit" | "too_long";

/** Confere os dígitos verificadores (Resolução CNJ 65/2008, módulo 97) sem esperar o envio. */
export function checkCnj(text: string): CnjCheck {
	const digits = text.replace(/\D/g, "");
	if (digits.length < 20) return "incomplete";
	if (digits.length > 20) return "too_long";
	// O dígito verificador (posições 8 e 9) vai para o fim; o número inteiro dividido por 97 dá resto 1.
	const reordered = `${digits.slice(0, 7)}${digits.slice(9)}${digits.slice(7, 9)}`;
	return BigInt(reordered) % 97n === 1n ? "ok" : "wrong_digit";
}

export const CNJ_MESSAGE: Record<Exclude<CnjCheck, "ok">, string> = {
	incomplete: "O número do processo tem 20 dígitos. Falta uma parte.",
	too_long: "O número do processo tem 20 dígitos. Este tem mais.",
	wrong_digit: "Este número não existe. Confira os dígitos digitados.",
};
