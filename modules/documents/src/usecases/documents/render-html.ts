import { type Block, type Inline, parseContent } from "./content.ts";
import { FIELD_LABELS, type FieldValues } from "./fields.ts";

const ENTITIES: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
	"'": "&#39;",
};
const escapeHtml = (text: string) =>
	text.replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char);

/**
 * Prévia para a tela. Só saem as marcas escritas neste arquivo, sem atributo vindo do texto; tudo o que a
 * pessoa ou o cadastro trouxe passa por `escapeHtml`. Campo sem valor aparece destacado, nunca em branco.
 */
export function renderHtml(content: string, values: FieldValues): string {
	return parseContent(content)
		.blocks.map((block) => renderBlock(block, values))
		.join("\n");
}

function renderBlock(block: Block, values: FieldValues): string {
	switch (block.type) {
		case "heading":
			return `<h${block.level}>${renderInlines(block.inlines, values)}</h${block.level}>`;
		case "paragraph":
			return `<p class="align-${block.align}">${renderInlines(block.inlines, values)}</p>`;
		case "quote":
			return `<blockquote>${renderInlines(block.inlines, values)}</blockquote>`;
		case "list":
			return `<ul class="items">${block.items
				.map(
					(item) =>
						`<li><span class="marker">${escapeHtml(item.marker)}</span> ${renderInlines(item.inlines, values)}</li>`,
				)
				.join("")}</ul>`;
		case "page_break":
			return '<hr class="page-break">';
	}
}

function renderInlines(inlines: Inline[], values: FieldValues): string {
	return inlines
		.map((part) => {
			const text = "text" in part ? part.text : values[part.field];
			let html =
				text === undefined && "field" in part
					? `<mark class="missing-field" data-field="${part.field}">${escapeHtml(FIELD_LABELS[part.field])}</mark>`
					: escapeHtml(text ?? "").replaceAll("\n", "<br>");
			if (part.underline) html = `<u>${html}</u>`;
			if (part.italic) html = `<em>${html}</em>`;
			if (part.bold) html = `<strong>${html}</strong>`;
			return html;
		})
		.join("");
}
