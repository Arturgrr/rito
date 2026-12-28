/**
 * CPF, CNPJ e RG digitados no texto não podem chegar ao agente de IA. Cada valor vira `{{oculto.N}}`, na
 * ordem em que aparece na versão. Quando o agente devolve o texto editado, os mesmos marcadores voltam a
 * ser os valores originais, então a revisão dele não estraga a peça.
 */
const PERSONAL = new RegExp(
	[
		String.raw`(?<![\d.])\d{3}\.\d{3}\.\d{3}[-.]\d{2}(?!\d)`,
		String.raw`(?<![\w.])[\dA-Z]{2}\.[\dA-Z]{3}\.[\dA-Z]{3}/[\dA-Z]{4}-\d{2}(?!\d)`,
		String.raw`(?<![\d.,-])(?:\d{9}-\d{2}|\d{11}|\d{12}-\d{2}|\d{14})(?!\d)`,
		String.raw`(?<=\b(?:RG|identidade)\b[^\d\n]{0,30})(?:[A-Z]{2}[- ]?)?\d(?:\.?\d){4,10}(?:-[\dX])?`,
	].join("|"),
	"gi",
);
const HIDDEN = /\{\{\s*oculto\.(\d{1,5})\s*\}\}/g;

export function hidePersonalData(content: string): {
	content: string;
	hidden: string[];
} {
	const numbers = new Map<string, number>();
	const text = content.replace(PERSONAL, (value) => {
		const number = numbers.get(value) ?? numbers.size + 1;
		numbers.set(value, number);
		return `{{oculto.${number}}}`;
	});
	return { content: text, hidden: [...numbers.keys()] };
}

/** Marcador que a versão de origem não tinha continua como está, e a validação de campos o recusa. */
export function restorePersonalData(content: string, source: string): string {
	const { hidden } = hidePersonalData(source);
	return content.replace(
		HIDDEN,
		(marker, number: string) => hidden[Number(number) - 1] ?? marker,
	);
}

/** Para título e nota, que o agente só lê. */
export function maskInline(text: string): string {
	return text.replace(PERSONAL, "***");
}
