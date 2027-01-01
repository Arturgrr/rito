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
/** Baixo de propósito: também limita quantos números um agente consegue testar de uma vez. */
const AGENT_MAX_VALUES = 100;
const AGENT_MAX_MARKERS = 1_000;

/** Do id do marcador para o valor, na ordem em que apareceram no documento. */
export type HiddenValues = ReadonlyMap<string, string>;

const digitsOf = (text: string) => text.replace(/\D/g, "");

/** O mesmo texto, no mesmo tamanho, com os marcadores apagados: a busca faz uma passada só. */
const withoutMarkers = (text: string) =>
	text.replace(MARKER, (marker) => "{".repeat(marker.length));

/** Um item por ocorrência. */
function findValues(plain: string): string[] {
	const values: string[] = [];
	const collect = (value: string) => {
		values.push(value);
		// A chave impede que "RG" case com um número que está depois de outro dado.
		return "{}";
	};
	hideTaxIds(plain, collect).replace(PERSONAL, collect);
	return values;
}

interface Span {
	start: number;
	end: number;
	value: string;
}

/** Todo valor tem pelo menos isto; o começo dele diz se vale a pena comparar o resto. */
const PREFIX = 4;

/**
 * Procura os valores ao pé da letra, sem olhar o que vem antes e depois, e também com outra pontuação.
 * Trechos que se sobrepõem viram um só, para não sobrar pedaço de número à vista. O tempo cresce com o
 * texto, não com o texto vezes a quantidade de valores.
 */
function findSpans(plain: string, values: ReadonlySet<string>): Span[] {
	if (values.size === 0) return [];
	const lengths = new Map<string, Set<number>>();
	const digits = new Set<string>();
	for (const value of values) {
		const prefix = value.slice(0, PREFIX);
		const known = lengths.get(prefix) ?? new Set();
		lengths.set(prefix, known.add(value.length));
		const number = digitsOf(value);
		if (number.length >= MIN_DIGITS) digits.add(number);
	}
	const found: [number, number][] = [];
	for (let at = 0; at + PREFIX <= plain.length; at++) {
		for (const length of lengths.get(plain.slice(at, at + PREFIX)) ?? []) {
			if (values.has(plain.slice(at, at + length))) {
				found.push([at, at + length]);
			}
		}
	}
	for (const { 0: number, index } of plain.matchAll(NUMBER)) {
		if (digits.has(digitsOf(number)))
			found.push([index, index + number.length]);
	}
	found.sort(([a], [b]) => a - b);
	const merged: [number, number][] = [];
	for (const [start, end] of found) {
		const last = merged.at(-1);
		if (last && start < last[1]) last[1] = Math.max(last[1], end);
		else merged.push([start, end]);
	}
	return merged.map(([start, end]) => ({
		start,
		end,
		value: plain.slice(start, end),
	}));
}

function replaceSpans(
	text: string,
	spans: readonly Span[],
	replace: (value: string) => string,
): string {
	let result = "";
	let at = 0;
	for (const { start, end, value } of spans) {
		result += text.slice(at, start) + replace(value);
		at = end;
	}
	return result + text.slice(at);
}

export interface Hidden {
	content: string;
	/** Valores que ganharam id agora. */
	added: Map<string, string>;
}

/** Um id sem uso. São curtos para o agente copiar sem errar. */
function newId(...used: HiddenValues[]): string {
	const id = crypto.randomUUID().slice(0, 8);
	return used.some((ids) => ids.has(id)) ? newId(...used) : id;
}

/**
 * O que um agente escreveu. Os valores ganham sempre ids novos: o id de um valor que o documento já tem
 * confirmaria o número que ele chutou.
 */
export function hideAgentText(text: string, known: HiddenValues): Hidden {
	const plain = withoutMarkers(text);
	// Conta antes de trocar: trocar é a parte cara.
	const values = findValues(plain);
	const spans =
		values.length > AGENT_MAX_VALUES ? [] : findSpans(plain, new Set(values));
	if (Math.max(values.length, spans.length) > AGENT_MAX_VALUES) {
		throw new AppError(
			"invalid_input",
			"O texto tem CPF, telefone ou e-mail demais. Uma pessoa precisa incluir esses dados na tela do Rito.",
		);
	}
	const added = new Map<string, string>();
	const content = replaceSpans(text, spans, (value) => {
		const id = newId(known, added);
		added.set(id, value);
		return `{{oculto.${id}}}`;
	});
	return { content, added };
}

/**
 * O que uma pessoa salvou, já com os valores no lugar dos marcadores.
 *
 * `agentRead` é o texto guardado da versão anterior quando algum agente já escreveu neste documento. Então
 * o número chutado por ele pode estar no texto, igual a um dado de verdade, e nada pode mostrar que são
 * iguais: cada ocorrência ganha um id novo, e a que o agente deixou à vista continua à vista.
 */
export function hidePersonText(
	text: string,
	known: HiddenValues,
	agentRead: string | null = null,
): Hidden {
	const ids = new Map<string, string>();
	for (const [id, value] of known) if (!ids.has(value)) ids.set(value, id);
	const values = new Set([...ids.keys(), ...findValues(text)]);
	const spans = findSpans(text, values);
	const visible =
		agentRead === null
			? new Set<Span>()
			: stillVisible(spans, agentRead, known, new Set(ids.keys()));
	const added = new Map<string, string>();
	const content = replaceSpans(
		text,
		spans.filter((span) => !visible.has(span)),
		(value) => {
			let id = agentRead === null ? ids.get(value) : undefined;
			if (id === undefined) {
				id = newId(known, added);
				ids.set(value, id);
				added.set(id, value);
			}
			return `{{oculto.${id}}}`;
		},
	);
	return { content, added };
}

/** Compara a n-ésima vez que o valor aparece antes e agora. Se a quantidade mudou, esconde todas. */
function stillVisible(
	spans: readonly Span[],
	before: string,
	known: HiddenValues,
	values: ReadonlySet<string>,
): Set<Span> {
	const old = [
		...findSpans(withoutMarkers(before), values).map(({ start, value }) => ({
			start,
			value,
			hidden: false,
		})),
		...[...before.matchAll(MARKER)].map(({ index, 1: id = "" }) => ({
			start: index,
			value: known.get(id) ?? "",
			hidden: true,
		})),
	].sort((a, b) => a.start - b.start);
	const oldByValue = Map.groupBy(old, ({ value }) => value);
	const result = new Set<Span>();
	for (const [value, now] of Map.groupBy(spans, (span) => span.value)) {
		const then = oldByValue.get(value);
		if (then?.length !== now.length) continue;
		now.forEach((span, index) => {
			if (then[index]?.hidden === false) result.add(span);
		});
	}
	return result;
}

/** Conta sem trocar nada, para recusar texto feito para travar o servidor. */
export function assertFewMarkers(text: string): void {
	let count = 0;
	for (const _ of text.matchAll(MARKER)) count += 1;
	if (count <= AGENT_MAX_MARKERS) return;
	throw new AppError(
		"invalid_input",
		"O texto tem marcadores demais. Uma pessoa precisa fazer esta alteração na tela do Rito.",
	);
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
 * Versão antiga pode ter à vista um valor que só depois foi reconhecido como dado pessoal (`later`). Ele
 * ganha um marcador que não serve para salvar.
 */
export function hideInOldVersion(
	text: string,
	later: ReadonlySet<string>,
): string {
	return replaceSpans(
		text,
		findSpans(withoutMarkers(text), later),
		() => "{{oculto.versao-antiga}}",
	);
}

/** Para título, nota e nome, que o agente só lê. */
export function maskInline(
	text: string,
	hidden: HiddenValues = new Map(),
): string {
	const values = new Set([...hidden.values(), ...findValues(text)]);
	return replaceSpans(text, findSpans(text, values), () => "***");
}
