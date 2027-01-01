import { normalized } from "./plain-text.ts";

const SECRET = /segredo de justica|tramita em sigilo|processo sigiloso/;

/**
 * O DJEN não tem campo para isso. O tribunal troca o nome da parte por "Segredo de Justiça" ou "SIGILO"; no
 * texto, "sigilo" sozinho não basta ("quebra de sigilo bancário").
 */
export const isSecret = (text: string, partyNames: readonly string[] = []) =>
	SECRET.test(normalized(text)) ||
	partyNames.some((name) => /segredo|sigilo/.test(normalized(name)));

export function safeLink(link: string | null): string | null {
	return link && /^https?:\/\//i.test(link) && URL.canParse(link) ? link : null;
}
