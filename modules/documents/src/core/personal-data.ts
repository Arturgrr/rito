import { hideTaxIds } from "@rito/module-kit";

/**
 * CPF, CNPJ, RG, telefone e e-mail digitados no texto não podem chegar ao agente de IA. Cada valor vira
 * `{{oculto.N}}`. Quando o agente devolve o texto editado, os mesmos marcadores voltam a ser os valores
 * originais, então ocultar algo a mais não estraga a peça.
 *
 * Telefone só conta com formato inconfundível: DDD entre parênteses, celular `9XXXX-XXXX`, ou logo depois
 * de "telefone" e parecidos. `3333-4444` solto fica, porque é igual a `2024-2025`.
 */
const NUMBER_START = String.raw`(?<!\d|\d[.\-/])`;
const NUMBER_END = String.raw`(?!\d|[.\-/]\d)`;
const PERSONAL = new RegExp(
	[
		String.raw`(?<=\b(?:RG|identidade)\b[^\d\n{]{0,30})(?:[A-Z]{2}[- ]?)?\d(?:\.?\d){4,10}(?:-[\dX])?`,
		String.raw`(?<![A-Z0-9.%+\\-])[A-Z0-9][\w.%+\\-]{0,63}@[A-Z0-9-]{1,63}(?:\.[A-Z0-9-]{1,63}){1,5}`,
		String.raw`(?:\+55[ ]?)?\(0?\d{2}\)[ ]?9?[ ]?\d{4}[-. ]?\d{4}${NUMBER_END}`,
		String.raw`(?:\+55[ ]?|${NUMBER_START})(?:\d{2}[ ])?9[ ]?\d{4}-\d{4}${NUMBER_END}`,
		String.raw`\+55[ ]?\d{2}[ ]?9?\d{4}[-. ]?\d{4}${NUMBER_END}`,
		String.raw`(?<=\b(?:tel|telefone|fone|celular|whatsapp)\b[^\d\n{]{0,20})(?:\d{2}[ .-]?)?9?\d{4}[-. ]?\d{4}${NUMBER_END}`,
	].join("|"),
	"gi",
);
const HIDDEN = /\{\{\s*oculto\.(\d{1,5})\s*\}\}/g;

const replacePersonal = (text: string, replace: (value: string) => string) =>
	hideTaxIds(text, replace).replace(PERSONAL, replace);

export function hidePersonalData(content: string): {
	content: string;
	hidden: string[];
} {
	const numbers = new Map<string, number>();
	const text = replacePersonal(content, (value) => {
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
	return replacePersonal(text, () => "***");
}
