import { AppError, hideTaxIds } from "@rito/module-kit";

/**
 * CPF, CNPJ, RG, telefone e e-mail digitados no texto não podem chegar ao agente de IA. No banco o texto
 * fica com `{{oculto.<id>}}` no lugar de cada valor, e o valor fica à parte, na versão em que apareceu. Só
 * leitura feita por pessoa troca o marcador de volta. Se o valor voltasse ao texto, o agente poderia ler o
 * dado mudando o que está em volta dele.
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
const MARKER = /\{\{[ ]*oculto\.([^{}\n]{0,60}?)[ ]*\}\}/g;
const NUMBER = /\d(?:[.\-/]?\d)*/g;
/** Menos dígitos que isso, com outra pontuação, poderia ser qualquer número. */
const MIN_DIGITS = 7;

/** Do id do marcador para o valor, na ordem em que apareceram no documento. */
export type HiddenValues = ReadonlyMap<string, string>;

const digitsOf = (text: string) => text.replace(/\D/g, "");

function findValues(text: string): Set<string> {
	const values = new Set<string>();
	const collect = (value: string) => {
		values.add(value);
		// A chave impede que "RG" case com um número que está depois de outro dado.
		return "{}";
	};
	hideTaxIds(text, collect).replace(PERSONAL, collect);
	return values;
}

/**
 * Procura os valores ao pé da letra, sem olhar o que vem antes e depois, e também com outra pontuação.
 * Trechos que se sobrepõem viram um só, para não sobrar pedaço de número à vista.
 */
function replaceValues(
	text: string,
	values: ReadonlySet<string>,
	replace: (found: string) => string,
): string {
	const spans: [number, number][] = [];
	for (const value of values) {
		for (
			let at = text.indexOf(value);
			at >= 0;
			at = text.indexOf(value, at + 1)
		) {
			spans.push([at, at + value.length]);
		}
	}
	const digits = new Set(
		[...values].map(digitsOf).filter((item) => item.length >= MIN_DIGITS),
	);
	for (const { 0: found, index } of text.matchAll(NUMBER)) {
		if (digits.has(digitsOf(found))) spans.push([index, index + found.length]);
	}
	spans.sort(([a], [b]) => a - b);
	let result = "";
	let end = 0;
	for (let index = 0; index < spans.length; index++) {
		const [start, stop] = spans[index] ?? [0, 0];
		let last = stop;
		while ((spans[index + 1]?.[0] ?? Number.POSITIVE_INFINITY) < last) {
			index += 1;
			last = Math.max(last, spans[index]?.[1] ?? 0);
		}
		result += text.slice(end, start) + replace(text.slice(start, last));
		end = last;
	}
	return result + text.slice(end);
}

/** Aplica só ao que está entre os marcadores, que passam intactos. */
function outsideMarkers(text: string, work: (part: string) => string): string {
	let result = "";
	let end = 0;
	for (const { 0: marker, index } of text.matchAll(MARKER)) {
		result += work(text.slice(end, index)) + marker;
		end = index + marker.length;
	}
	return result + work(text.slice(end));
}

/**
 * Troca os valores por marcadores. Devolve os que ainda não tinham id.
 *
 * `known` são os valores que o documento já tem. Em texto de agente, passe um mapa vazio: usar o mesmo id
 * confirmaria a ele que o número que chutou está no documento.
 */
export function hidePersonalData(
	text: string,
	known: HiddenValues,
): { content: string; added: Map<string, string> } {
	const added = new Map<string, string>();
	const ids = new Map<string, string>();
	for (const [id, value] of known) if (!ids.has(value)) ids.set(value, id);
	const values = new Set(ids.keys());
	outsideMarkers(text, (part) => {
		for (const value of findValues(part)) values.add(value);
		return "";
	});
	const content = outsideMarkers(text, (part) =>
		replaceValues(part, values, (value) => {
			const id = ids.get(value) ?? crypto.randomUUID().slice(0, 8);
			if (!ids.has(value)) {
				ids.set(value, id);
				added.set(id, value);
			}
			return `{{oculto.${id}}}`;
		}),
	);
	return { content, added };
}

/** Só para mostrar, exportar ou conferir para uma pessoa. O resultado nunca vai para agente. */
export function revealPersonalData(
	content: string,
	hidden: HiddenValues,
): string {
	return content.replace(MARKER, (marker, id: string) => {
		const value = hidden.get(id);
		if (value !== undefined) return value;
		throw new AppError(
			"invalid_input",
			`O marcador ${marker} não é deste documento. Leia a versão atual e mantenha os marcadores exatamente como estão.`,
		);
	});
}

/**
 * Versão antiga pode ter à vista um valor que só depois foi reconhecido como dado pessoal. O que não tem id
 * ganha um marcador que não serve para salvar.
 */
export function hideInOldVersion(text: string, hidden: HiddenValues): string {
	const { content, added } = hidePersonalData(text, hidden);
	return content.replace(MARKER, (marker, id: string) =>
		added.has(id) ? "{{oculto.versao-antiga}}" : marker,
	);
}

/** Para título, nota e nome, que o agente só lê. */
export function maskInline(
	text: string,
	hidden: HiddenValues = new Map(),
): string {
	return replaceValues(
		text,
		new Set([...hidden.values(), ...findValues(text)]),
		() => "***",
	);
}
