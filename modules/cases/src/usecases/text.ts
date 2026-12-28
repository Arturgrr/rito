import { hideTaxIds } from "@rito/module-kit";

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
