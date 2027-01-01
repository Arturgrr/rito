import { hideTaxIds, type RequestContext } from "@rito/module-kit";

/** Título, andamento e anotação costumam trazer CPF das partes: pessoa vê inteiro, agente vê sem. */
export function textFor(ctx: RequestContext) {
	const show = (text: string) =>
		ctx.actor.kind === "agent" ? hideTaxIds(text) : text;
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

/** Nome ou título para a trilha: sem CPF/CNPJ e curto, porque o resumo dela tem limite de tamanho. */
export function shortLabel(text: string): string {
	const letters = [...hideTaxIds(text)];
	return letters.length > 120
		? `${letters.slice(0, 120).join("")}…`
		: letters.join("");
}
