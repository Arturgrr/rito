/**
 * O mesmo formato que a API aceita (`modules/documents/src/usecases/documents/content.ts`), lido aqui para a prévia
 * acompanhar a digitação. Diferente da API, nunca recusa: o que está errado vira um aviso em `problems`.
 * Mudou o formato lá, mude aqui.
 */
export interface Marks {
	bold: boolean;
	italic: boolean;
	underline: boolean;
}
export type Inline = Marks & ({ text: string } | { field: string });
export type Block =
	| { type: "heading"; level: 1 | 2 | 3; inlines: Inline[] }
	| {
			type: "paragraph";
			align: "left" | "center" | "right" | "justify";
			inlines: Inline[];
	  }
	| { type: "quote"; inlines: Inline[] }
	| { type: "list"; items: { marker: string; inlines: Inline[] }[] }
	| { type: "page_break" };

const ALIGNMENTS = {
	esquerda: "left",
	centro: "center",
	direita: "right",
} as const;

export function parseMarkdown(
	content: string,
	knownFields: ReadonlySet<string> | null,
): { blocks: Block[]; problems: string[] } {
	const blocks: Block[] = [];
	const problems = new Set<string>();
	const inline = (text: string) => parseInline(text, knownFields, problems);
	let paragraph: string[] = [];
	let quote: string[] = [];

	const flush = () => {
		if (paragraph.length > 0) {
			const text = paragraph.join("\n");
			const [, name, rest] =
				/^\[(esquerda|centro|direita)\][ \n]?(.*)$/s.exec(text) ?? [];
			blocks.push({
				type: "paragraph",
				align:
					name === "esquerda" || name === "centro" || name === "direita"
						? ALIGNMENTS[name]
						: "justify",
				inlines: inline(rest ?? text),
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
			const { length } = heading[1];
			blocks.push({
				type: "heading",
				level: length === 1 ? 1 : length === 2 ? 2 : 3,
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
	}
	flush();
	return { blocks, problems: [...problems] };
}

const TOKEN =
	/\\[\\*_#>[\]-]|\{\{[ ]*([^{}\n]{0,60}?)[ ]*\}\}|\*\*|\*|_+|[^\\*_{]+|[\s\S]/g;

const MARKS: Record<string, keyof Marks> = {
	"**": "bold",
	"*": "italic",
	// "___" é lacuna comum em petição, não sublinhado.
	__: "underline",
};

interface Piece {
	text: string;
	field?: string;
	mark?: keyof Marks | undefined;
	paired?: boolean;
}

function parseInline(
	text: string,
	knownFields: ReadonlySet<string> | null,
	problems: Set<string>,
): Inline[] {
	const pieces: Piece[] = [];
	const open: Partial<Record<keyof Marks, Piece>> = {};
	for (const match of text.matchAll(TOKEN)) {
		const [token, field] = match;
		if (field !== undefined) {
			if (knownFields && !knownFields.has(field)) {
				problems.add(`O campo {{${field}}} não existe.`);
			}
			pieces.push({ text: "", field });
			continue;
		}
		if (token.length === 2 && token.startsWith("\\")) {
			pieces.push({ text: token.slice(1) });
			continue;
		}
		const mark = MARKS[token];
		const piece: Piece = { text: token, mark };
		if (mark) {
			const before = text[match.index - 1] ?? " ";
			const after = text[match.index + token.length] ?? " ";
			const opener = open[mark];
			if (opener && /\S/.test(before)) {
				opener.paired = true;
				piece.paired = true;
				delete open[mark];
			} else if (!opener && /\S/.test(after)) {
				open[mark] = piece;
			}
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
		if (piece.field !== undefined) {
			inlines.push({ field: piece.field, ...marks });
			continue;
		}
		const last = inlines.at(-1);
		if (
			last &&
			"text" in last &&
			last.bold === marks.bold &&
			last.italic === marks.italic &&
			last.underline === marks.underline
		) {
			last.text += piece.text;
		} else {
			inlines.push({ text: piece.text, ...marks });
		}
	}
	for (const part of inlines) {
		if ("text" in part && /\{\{|\}\}/.test(part.text)) {
			problems.add(
				"Há um campo mal escrito. Apague-o e use o botão “Inserir campo”.",
			);
		}
	}
	return inlines;
}
