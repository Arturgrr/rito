import { AppError } from "@rito/module-kit";
import { cleanContent, normalizeContent } from "./content.ts";
import {
	type HiddenValues,
	hidePersonalData,
	revealPersonalData,
} from "./personal-data.ts";

const NONE: HiddenValues = new Map();
/** Também limita quantos números um agente consegue testar de uma vez. */
const AGENT_MAX_VALUES = 2_000;

/** Confere o texto e separa os dados pessoais. O que volta em `content` pode ser lido por agente. */
export function toStoredContent(
	content: string,
	authorKind: "user" | "agent",
	known: HiddenValues = NONE,
): { content: string; hidden: Record<string, string> } {
	const text = cleanContent(content);
	const complete = normalizeContent(revealPersonalData(text, known));
	const stored =
		authorKind === "agent"
			? hidePersonalData(text, NONE)
			: hidePersonalData(complete, known);
	if (
		authorKind === "agent" &&
		stored.added.size > 0 &&
		known.size + stored.added.size > AGENT_MAX_VALUES
	) {
		throw new AppError(
			"invalid_input",
			"O texto tem CPF, telefone ou e-mail demais. Uma pessoa precisa incluir esses dados na tela do Rito.",
		);
	}
	return { content: stored.content, hidden: Object.fromEntries(stored.added) };
}
