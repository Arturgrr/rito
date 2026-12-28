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

/** Título do caso para a trilha: sem CPF/CNPJ e curto, porque o resumo da trilha tem limite de tamanho. */
export function caseLabel(title: string): string {
	const letters = [...hideTaxIds(title)];
	const short =
		letters.length > 120
			? `${letters.slice(0, 120).join("")}…`
			: letters.join("");
	return `"${short}"`;
}

export const formatCnj = (number: string) =>
	number.replace(
		/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/,
		"$1-$2.$3.$4.$5.$6",
	);
