import type { RequestContext } from "@rito/module-kit";

const CNPJ =
	/(?<![\dA-Z]|\d[.\-/])(?:[\dA-Z]{2}\.?[\dA-Z]{3}\.?[\dA-Z]{3}\/[\dA-Z]{4}-?\d{2}|\d{14})(?!\d)/gi;
const CPF =
	/(?<!\d|\d[.\-/])\d{3}[.\s]?\d{3}[.\s]?\d{3}[-./\s]?\d{2}(?!\d|[.\-/]\d)/g;

/** Andamento, título e anotação são texto livre e costumam trazer CPF das partes. */
export const hideDocumentsIn = (text: string) =>
	text.replace(CNPJ, "[CNPJ oculto]").replace(CPF, "[CPF oculto]");

/** Texto livre como quem pediu pode ver: pessoa vê inteiro, agente vê sem CPF/CNPJ. */
export function textFor(ctx: RequestContext) {
	const show = (text: string) =>
		ctx.actor.kind === "agent" ? hideDocumentsIn(text) : text;
	return {
		show,
		showNullable: (text: string | null) => text && show(text),
	};
}

export const normalize = (text: string) =>
	text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim();
