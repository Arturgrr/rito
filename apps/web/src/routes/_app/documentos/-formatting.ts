/** Texto e seleção de uma `<textarea>`. */
export interface Selection {
	text: string;
	start: number;
	end: number;
}

/** Troca de um trecho: é assim, e não o texto inteiro, para o "desfazer" do navegador funcionar. */
export interface Edit {
	from: number;
	to: number;
	insert: string;
	selectStart: number;
	selectEnd: number;
}

export type Mark = "bold" | "italic";
export type LineStyle =
	"title" | "subtitle" | "list" | "numbered" | "quote" | "center";

const LINE_PREFIX =
	/^[ \t]*(?:#{1,3} +|>(?: |$)|(?:-|\d{1,3}[.)]|[a-z]\)) +|\[(?:esquerda|centro|direita)\] ?)/;
const SAMPLE: Record<Mark, string> = {
	bold: "texto em negrito",
	italic: "texto em itálico",
};

/** Quantos `*` encostam na posição, para um lado ou para o outro: 1 é itálico, 2 negrito, 3 os dois. */
function stars(text: string, position: number, step: 1 | -1): number {
	let count = 0;
	let index = step === 1 ? position : position - 1;
	while (text[index] === "*") {
		count += 1;
		index += step;
	}
	return count;
}

const has = (count: number, mark: Mark) =>
	mark === "bold" ? count >= 2 : count % 2 === 1;

export function toggleMark(selection: Selection, mark: Mark): Edit {
	const { text } = selection;
	const sign = mark === "bold" ? "**" : "*";
	if (selection.start === selection.end) {
		const { start } = selection;
		return {
			from: start,
			to: start,
			insert: `${sign}${SAMPLE[mark]}${sign}`,
			selectStart: start + sign.length,
			selectEnd: start + sign.length + SAMPLE[mark].length,
		};
	}

	// Uma marca não atravessa parágrafos: cada linha selecionada ganha a sua.
	const spans: Span[] = [];
	for (
		let lineStart = startOfLine(text, selection.start);
		lineStart < selection.end;
		lineStart = endOfLine(text, lineStart) + 1
	) {
		const lineEnd = endOfLine(text, lineStart);
		const prefix =
			LINE_PREFIX.exec(text.slice(lineStart, lineEnd))?.[0].length ?? 0;
		// O sinal só vale encostado na palavra.
		const words = shrink(text, /\s/, {
			start: Math.max(selection.start, lineStart + prefix),
			end: Math.min(selection.end, lineEnd),
		});
		const inside = shrink(text, /[\s*]/, words);
		const span = isMarked(text, inside, mark) ? inside : words;
		if (span.start < span.end) spans.push(span);
	}
	const [first] = spans;
	const last = spans.at(-1);
	if (!first || !last) {
		const { start, end } = selection;
		return {
			from: end,
			to: end,
			insert: "",
			selectStart: start,
			selectEnd: end,
		};
	}

	const clean = (body: string) =>
		mark === "bold"
			? body.replaceAll("**", "")
			: body.replace(/(?<!\*)\*(?!\*)/g, "");
	const bodyOf = ({ start, end }: Span) => text.slice(start, end);
	const remove = spans.every(
		(span) =>
			isMarked(text, span, mark) && clean(bodyOf(span)) === bodyOf(span),
	);
	const outside = remove ? sign.length : 0;
	const from = first.start - outside;
	const to = last.end + outside;
	let insert = "";
	let position = from;
	for (const span of spans) {
		const wrap = isMarked(text, span, mark) ? "" : sign;
		insert += text.slice(position, span.start - outside);
		insert += `${wrap}${clean(bodyOf(span))}${wrap}`;
		position = span.end + outside;
	}
	const padding = (span: Span) =>
		isMarked(text, span, mark) ? 0 : sign.length;
	return {
		from,
		to,
		insert,
		selectStart: from + padding(first),
		selectEnd: from + insert.length - padding(last),
	};
}

interface Span {
	start: number;
	end: number;
}

function shrink(text: string, skip: RegExp, { start, end }: Span): Span {
	let from = start;
	let to = end;
	while (from < to && skip.test(text[from] ?? "")) from += 1;
	while (to > from && skip.test(text[to - 1] ?? "")) to -= 1;
	return { start: from, end: to };
}

function isMarked(text: string, { start, end }: Span, mark: Mark): boolean {
	return (
		start < end &&
		has(stars(text, start, -1), mark) &&
		has(stars(text, end, 1), mark)
	);
}

const PREFIX: Record<Exclude<LineStyle, "numbered">, string> = {
	title: "# ",
	subtitle: "## ",
	list: "- ",
	quote: "> ",
	center: "[centro] ",
};

const IS_STYLE: Record<LineStyle, RegExp> = {
	title: /^[ \t]*# /,
	subtitle: /^[ \t]*## /,
	list: /^[ \t]*- /,
	numbered: /^[ \t]*\d{1,3}[.)] /,
	quote: /^[ \t]*>/,
	center: /^[ \t]*\[centro\]/,
};

/** Aplica o estilo às linhas tocadas pela seleção, ou tira, se todas já o têm. */
export function toggleLineStyle(selection: Selection, style: LineStyle): Edit {
	const { text } = selection;
	const from = startOfLine(text, selection.start);
	// Terminar a seleção no começo de uma linha não inclui essa linha.
	const last =
		selection.end > selection.start && text[selection.end - 1] === "\n"
			? selection.end - 1
			: selection.end;
	const to = endOfLine(text, Math.max(last, from));
	const lines = text.slice(from, to).split("\n");
	const filled = lines.filter((line) => line.trim() !== "");
	const remove =
		filled.length > 0 && filled.every((line) => IS_STYLE[style].test(line));
	let number = 0;
	const insert = lines
		.map((line) => {
			if (line.trim() === "" && lines.length > 1) return line;
			const plain = line.replace(LINE_PREFIX, "");
			if (remove) return plain;
			number += 1;
			return (style === "numbered" ? `${number}. ` : PREFIX[style]) + plain;
		})
		.join("\n");
	const single = lines.length === 1;
	const end = from + insert.length;
	const caret = Math.max(from, last + insert.length - (lines[0]?.length ?? 0));
	return {
		from,
		to,
		insert,
		selectStart: single ? caret : from,
		selectEnd: single ? caret : end,
	};
}

export function insertField(selection: Selection, field: string): Edit {
	const insert = `{{${field}}}`;
	const caret = selection.start + insert.length;
	return {
		from: selection.start,
		to: selection.end,
		insert,
		selectStart: caret,
		selectEnd: caret,
	};
}

/** Enter dentro de uma lista cria o próximo item; em um item vazio, sai da lista. */
export function continueList(selection: Selection): Edit | null {
	const { text, start, end } = selection;
	if (start !== end) return null;
	const lineStart = startOfLine(text, start);
	const line = text.slice(lineStart, endOfLine(text, start));
	const [prefix, , marker] =
		/^([ \t]*)(-|\d{1,3}[.)]|[a-z]\)) +/.exec(line) ?? [];
	if (!prefix || !marker || start < lineStart + prefix.length) return null;
	if (line.slice(prefix.length).trim() === "") {
		return {
			from: lineStart,
			to: lineStart + line.length,
			insert: "",
			selectStart: lineStart,
			selectEnd: lineStart,
		};
	}
	const insert = `\n${nextMarker(marker)} `;
	return {
		from: start,
		to: start,
		insert,
		selectStart: start + insert.length,
		selectEnd: start + insert.length,
	};
}

function nextMarker(marker: string): string {
	const number = /^(\d+)([.)])$/.exec(marker);
	if (number) return `${Number(number[1]) + 1}${number[2]}`;
	if (marker === "-" || marker === "z)") return marker;
	return `${String.fromCharCode(marker.charCodeAt(0) + 1)})`;
}

function startOfLine(text: string, position: number): number {
	return position === 0 ? 0 : text.lastIndexOf("\n", position - 1) + 1;
}

function endOfLine(text: string, position: number): number {
	const end = text.indexOf("\n", position);
	return end < 0 ? text.length : end;
}
