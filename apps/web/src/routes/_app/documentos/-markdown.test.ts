import { expect, test } from "vitest";
import { diffTexts } from "./-diff.ts";
import {
	continueList,
	type Edit,
	insertField,
	type Selection,
	toggleLineStyle,
	toggleMark,
} from "./-formatting.ts";
import { parseMarkdown } from "./-markdown.ts";

/** `[` e `]` marcam a seleção; `|`, o cursor. */
function select(marked: string): Selection {
	const start = marked.search(/[[|]/);
	const text = marked.replace(/[[\]|]/g, "");
	const end = marked.includes("]") ? marked.indexOf("]") - 1 : start;
	return { text, start, end };
}

function apply({ text }: Selection, edit: Edit | null): string {
	if (!edit) return "nada";
	const result = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
	const { selectStart, selectEnd } = edit;
	return selectStart === selectEnd
		? `${result.slice(0, selectStart)}|${result.slice(selectStart)}`
		: `${result.slice(0, selectStart)}[${result.slice(selectStart, selectEnd)}]${result.slice(selectEnd)}`;
}

test("negrito e itálico ligam, desligam e não quebram o formato", () => {
	const bold = (text: string) =>
		apply(select(text), toggleMark(select(text), "bold"));
	const italic = (text: string) =>
		apply(select(text), toggleMark(select(text), "italic"));
	expect(bold("a [palavra] b")).toBe("a **[palavra]** b");
	expect(bold("a **[palavra]** b")).toBe("a [palavra] b");
	expect(bold("a [**palavra**] b")).toBe("a [palavra] b");
	expect(bold("a [palavra ]b")).toBe("a **[palavra]** b");
	expect(bold("[um **dois** três]")).toBe("**[um dois três]**");
	expect(bold("[**um** dois]")).toBe("**[um dois]**");
	expect(bold("[**um** e **dois**]")).toBe("**[um e dois]**");
	expect(bold("x |")).toBe("x **[texto em negrito]**");
	expect(italic("**[palavra]**")).toBe("***[palavra]***");
	expect(italic("***[palavra]***")).toBe("**[palavra]**");
	expect(bold("[- um\n\n- dois]")).toBe("- **[um**\n\n- **dois]**");
	expect(bold("- **[um**\n\n- **dois]**")).toBe("- [um\n\n- dois]");
	expect(bold("a[  ]b")).toBe("a[  ]b");
});

test("título, lista e citação trocam o começo da linha", () => {
	const style = (text: string, name: Parameters<typeof toggleLineStyle>[1]) =>
		apply(select(text), toggleLineStyle(select(text), name));
	expect(style("Dos fa|tos", "title")).toBe("# Dos fa|tos");
	expect(style("# Dos fa|tos", "title")).toBe("Dos fa|tos");
	expect(style("## Dos fa|tos", "title")).toBe("# Dos fa|tos");
	expect(style("|", "list")).toBe("- |");
	expect(style("\n|", "list")).toBe("\n- |");
	expect(style("[um\n\ndois]", "numbered")).toBe("[1. um\n\n2. dois]");
	expect(style("[1. um\n2. dois]", "list")).toBe("[- um\n- dois]");
	expect(style("[um\n]dois", "quote")).toBe("> um|\ndois");
	expect(
		toggleLineStyle({ text: "Título", start: 0, end: 0 }, "center").insert,
	).toBe("[centro] Título");
});

test("campo entra no lugar da seleção, e Enter continua a lista", () => {
	expect(insertField(select("Eu, [nome], digo"), "cliente.nome").insert).toBe(
		"{{cliente.nome}}",
	);
	const enter = (text: string) =>
		apply(select(text), continueList(select(text)));
	expect(enter("- um|")).toBe("- um\n- |");
	expect(enter("9. um|")).toBe("9. um\n10. |");
	expect(enter("a) um|")).toBe("a) um\nb) |");
	expect(enter("- um\n- |")).toBe("- um\n|");
	expect(enter("texto|")).toBe("nada");
	expect(enter("|- um")).toBe("nada");
});

test("a prévia lê o mesmo formato da API", () => {
	const plain = { bold: false, italic: false, underline: false };
	const { blocks, problems } = parseMarkdown(
		"# Dos fatos\n\nEu, **{{cliente.nome}}**,\nna ___ Vara\n\n> citação\n\n1. um\n5. cinco\n\n[centro] fim\n\n---\n<script>x</script> 2 * 3",
		new Set(["cliente.nome"]),
	);
	expect(problems).toEqual([]);
	expect(blocks).toEqual([
		{ type: "heading", level: 1, inlines: [{ text: "Dos fatos", ...plain }] },
		{
			type: "paragraph",
			align: "justify",
			inlines: [
				{ text: "Eu, ", ...plain },
				{ field: "cliente.nome", ...plain, bold: true },
				{ text: ",\nna ___ Vara", ...plain },
			],
		},
		{ type: "quote", inlines: [{ text: "citação", ...plain }] },
		{
			type: "list",
			items: [
				{ marker: "1.", inlines: [{ text: "um", ...plain }] },
				{ marker: "5.", inlines: [{ text: "cinco", ...plain }] },
			],
		},
		{
			type: "paragraph",
			align: "center",
			inlines: [{ text: "fim", ...plain }],
		},
		{ type: "page_break" },
		{
			type: "paragraph",
			align: "justify",
			inlines: [{ text: "<script>x</script> 2 * 3", ...plain }],
		},
	]);
});

test("campo que não existe ou mal escrito vira aviso, sem derrubar a prévia", () => {
	const known = new Set(["cliente.nome"]);
	expect(parseMarkdown("{{cliente.apelido}}", known).problems).toEqual([
		"O campo {{cliente.apelido}} não existe.",
	]);
	expect(parseMarkdown("{{cliente.nome", known).problems).toHaveLength(1);
	expect(parseMarkdown("{{cliente.apelido}}", null).problems).toEqual([]);
});

test("comparação mostra as palavras que mudaram e as linhas novas", () => {
	const lines = diffTexts(
		"# Fatos\n\nO valor é de cem reais.\n\nFim",
		"# Fatos\n\nO valor é de mil reais.\n\nPedido novo\n\nFim",
	);
	expect(lines.map(({ kind }) => kind)).toEqual([
		"same",
		"changed",
		"added",
		"same",
	]);
	expect(lines[1]?.parts).toEqual([
		{ kind: "same", text: "O valor é de " },
		{ kind: "removed", text: "cem" },
		{ kind: "added", text: "mil" },
		{ kind: "same", text: " reais." },
	]);
	expect(diffTexts("a\nb", "a\nb").every(({ kind }) => kind === "same")).toBe(
		true,
	);
});
