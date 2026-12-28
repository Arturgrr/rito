/** Põe a pontuação à medida que os dígitos chegam. Dígito sobrando não é cortado: a pessoa precisa ver o erro. */
function progressive(characters: string, pattern: string): string | null {
	if (characters.length > pattern.replace(/[^0]/g, "").length) return null;
	let result = "";
	let index = 0;
	for (const symbol of pattern) {
		if (index >= characters.length) break;
		result += symbol === "0" ? characters[index++] : symbol;
	}
	return result;
}

const onlyDigits = (text: string) => text.replace(/\D/g, "");

export function maskCpf(text: string): string {
	return progressive(onlyDigits(text), "000.000.000-00") ?? text;
}

/** O CNPJ pode ter letras (formato novo, de 2026). */
export function maskCnpj(text: string): string {
	const plain = text.toUpperCase().replace(/[^0-9A-Z]/g, "");
	return progressive(plain, "00.000.000/0000-00") ?? text;
}

/** Fixo ou celular com DDD. Número de fora do Brasil (`+351…`) ou 0800 fica como foi digitado. */
export function maskPhone(text: string): string {
	const digits = onlyDigits(text);
	if (/^\s*[+0]/.test(text) || /[^\d\s()\-.]/.test(text)) return text;
	return (
		progressive(
			digits,
			digits.length > 10 ? "(00) 00000-0000" : "(00) 0000-0000",
		) ?? text
	);
}

/** Aceita o número colado junto com outras palavras, como `Processo nº 5001234-…`. */
export function maskCnj(text: string): string {
	return progressive(onlyDigits(text), "0000000-00.0000.0.00.0000") ?? text;
}

/** Hora digitada de qualquer jeito (`9`, `930`, `14h30`) vira `HH:MM`. Se não for hora, fica como está. */
export function normalizeTime(text: string): string {
	const match =
		/^\s*(\d{1,2})(?:\s*[:hH.]\s*(\d{2})?|(\d{2}))?\s*(?:min)?\s*$/.exec(text);
	if (!match) return text;
	const hour = Number(match[1]);
	const minute = Number(match[2] ?? match[3] ?? "0");
	if (hour > 23 || minute > 59) return text;
	return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Aplica a máscara só quando a pessoa escreve no fim do texto. Corrigindo no meio ou apagando, ela
 * mudaria o cursor de lugar.
 */
export function maskWhileTyping(
	previous: string,
	next: string,
	mask: (text: string) => string,
): string {
	return next.length > previous.length && next.startsWith(previous)
		? mask(next)
		: next;
}
