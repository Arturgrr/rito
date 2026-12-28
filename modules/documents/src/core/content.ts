import { AppError } from "@rito/module-kit";
import { FIELD_LABELS, type FieldName, isFieldName } from "./fields.ts";

/**
 * Conteúdo da peça: um subconjunto fechado de Markdown, guardado como texto. HTML, imagem, link e tabela
 * não existem aqui; o que não está na lista abaixo é texto comum e sai escapado.
 *
 *     # Título   ## Subtítulo   ### Item        **negrito**  *itálico*  __sublinhado__  \* literal
 *     > citação longa                           - item   1. item   a) item
 *     [centro] texto   [direita] texto   [esquerda] texto        --- quebra de página
 *     {{cliente.nome}} campo preenchido na hora de gerar o documento
 */
export const CONTENT_MAX_LENGTH = 300_000;
const MAX_BLOCKS = 5_000;

export interface Marks {
	bold: boolean;
	italic: boolean;
	underline: boolean;
}
export type Inline = Marks & ({ text: string } | { field: FieldName });
export type Alignment = "left" | "center" | "right";
export type Block =
	| { type: "heading"; level: 1 | 2 | 3; inlines: Inline[] }
	| { type: "paragraph"; align: Alignment | "justify"; inlines: Inline[] }
	| { type: "quote"; inlines: Inline[] }
	/** O marcador fica como a pessoa escreveu: renumerar "5." mudaria o sentido de um pedido. */
	| { type: "list"; items: { marker: string; inlines: Inline[] }[] }
	| { type: "page_break" };

const ALIGNMENTS: Record<string, Alignment> = {
	esquerda: "left",
	centro: "center",
	direita: "right",
};
// biome-ignore lint/suspicious/noControlCharactersInRegex: são justamente os que quebram o XML do .docx
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]/g;

export function stripControl(text: string): string {
	return text.toWellFormed().replace(CONTROL, "");
}

export interface ParsedContent {
	blocks: Block[];
	fields: FieldName[];
}

export function cleanContent(content: string): string {
	return stripControl(content.replace(/\r\n?/g, "\n")).trimEnd();
}

/** Normaliza e confere antes de gravar. Devolve o texto que deve ser gravado. */
export function normalizeContent(content: string): string {
	const text = cleanContent(content);
	if (text.length > CONTENT_MAX_LENGTH) {
		throw new AppError("invalid_input", "O texto do documento é longo demais.");
	}
	parseContent(text);
	return text;
}

export function parseContent(content: string): ParsedContent {
	const blocks: Block[] = [];
	const fields = new Set<FieldName>();
	const inline = (text: string) => parseInline(text, fields);
	let paragraph: string[] = [];
	let quote: string[] = [];

	const flush = () => {
		if (paragraph.length > 0) {
			const [, name, rest] =
				/^\[(esquerda|centro|direita)\][ \n]?(.*)$/s.exec(
					paragraph.join("\n"),
				) ?? [];
			blocks.push({
				type: "paragraph",
				align: (name && ALIGNMENTS[name]) || "justify",
				inlines: inline(rest ?? paragraph.join("\n")),
			});
		}
		if (quote.length > 0) {
			blocks.push({ type: "quote", inlines: inline(quote.join("\n")) });
		}
		paragraph = [];
		quote = [];
	};

	for (const raw of content.split("\n")) {
		const line = raw.trim();
		const heading = /^(#{1,3}) +(\S.*)$/.exec(line);
		const quoted = /^>(?: (.*)|)$/.exec(line);
		const item = /^(-|\d{1,3}[.)]|[a-z]\)) +(\S.*)$/.exec(line);
		if (quoted) {
			if (paragraph.length > 0) flush();
			quote.push(quoted[1] ?? "");
			continue;
		}
		if (quote.length > 0) flush();
		if (line === "" || line === "---" || heading || item) flush();
		if (line === "---") {
			blocks.push({ type: "page_break" });
		} else if (heading?.[1] && heading[2]) {
			blocks.push({
				type: "heading",
				level: heading[1].length === 1 ? 1 : heading[1].length === 2 ? 2 : 3,
				inlines: inline(heading[2]),
			});
		} else if (item?.[1] && item[2]) {
			const entry = {
				marker: item[1] === "-" ? "•" : item[1],
				inlines: inline(item[2]),
			};
			const previous = blocks.at(-1);
			if (previous?.type === "list") previous.items.push(entry);
			else blocks.push({ type: "list", items: [entry] });
		} else if (line !== "") {
			paragraph.push(line);
		}
		if (blocks.length > MAX_BLOCKS) {
			throw new AppError("invalid_input", "O documento tem partes demais.");
		}
	}
	flush();
	return { blocks, fields: [...fields] };
}

const TOKEN =
	/\\[\\*_#>[\]-]|\{\{[ ]*([^{}\n]{0,60}?)[ ]*\}\}|\*\*|\*|_+|[^\\*_{]+|[\s\S]/g;

type Mark = keyof Marks;
interface Piece {
	text: string;
	field?: FieldName;
	/** Marcas que ligam ou desligam aqui. Sem par, o sinal continua sendo texto. */
	mark?: Mark;
	paired?: boolean;
}

/** Uma passada só: texto hostil com milhares de `*` soltos não pode custar tempo quadrático. */
function parseInline(text: string, fields: Set<FieldName>): Inline[] {
	const pieces: Piece[] = [];
	const open: Partial<Record<Mark, Piece>> = {};
	for (const match of text.matchAll(TOKEN)) {
		const [token, name] = match;
		if (name !== undefined) {
			const field = requireField(name);
			fields.add(field);
			pieces.push({ text: "", field });
			continue;
		}
		if (token.length === 2 && token.startsWith("\\")) {
			pieces.push({ text: token.slice(1) });
			continue;
		}
		const mark = markOf(token);
		if (!mark) {
			pieces.push({ text: token });
			continue;
		}
		const before = text[match.index - 1] ?? " ";
		const after = text[match.index + token.length] ?? " ";
		const piece: Piece = { text: token, mark };
		const opener = open[mark];
		if (opener && /\S/.test(before)) {
			opener.paired = true;
			piece.paired = true;
			delete open[mark];
		} else if (!opener && /\S/.test(after)) {
			open[mark] = piece;
		}
		pieces.push(piece);
	}

	const marks: Marks = { bold: false, italic: false, underline: false };
	const inlines: Inline[] = [];
	for (const piece of pieces) {
		if (piece.mark && piece.paired) {
			marks[piece.mark] = !marks[piece.mark];
			continue;
		}
		if (piece.field) {
			inlines.push({ field: piece.field, ...marks });
			continue;
		}
		const last = inlines.at(-1);
		if (last && "text" in last && sameMarks(last, marks)) {
			last.text += piece.text;
		} else {
			inlines.push({ text: piece.text, ...marks });
		}
	}
	for (const part of inlines) {
		if ("text" in part && /\{\{|\}\}/.test(part.text)) {
			throw new AppError(
				"invalid_input",
				"Há um campo mal escrito. Use o formato {{cliente.nome}}, com duas chaves de cada lado.",
			);
		}
	}
	return inlines;
}

function markOf(token: string): Mark | null {
	if (token === "**") return "bold";
	if (token === "*") return "italic";
	// "___" é lacuna comum em petição ("___ Vara"), não sublinhado.
	return token === "__" ? "underline" : null;
}

function sameMarks(a: Marks, b: Marks): boolean {
	return (
		a.bold === b.bold && a.italic === b.italic && a.underline === b.underline
	);
}

function requireField(name: string): FieldName {
	if (isFieldName(name)) return name;
	throw new AppError("invalid_input", `O campo {{${name}}} não existe.`, {
		field: name,
		validFields: Object.keys(FIELD_LABELS),
	});
}
