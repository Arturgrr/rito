import { cleanContent, normalizeContent } from "./content.ts";
import {
	assertFewMarkers,
	type HiddenValues,
	hideAgentText,
	hidePersonText,
	revealPersonalData,
} from "./personal-data.ts";

export interface StoredBefore {
	hidden: HiddenValues;
	latestContent: string;
	/** Algum agente já escreveu uma versão. */
	agentWrote: boolean;
}

const NEW_DOCUMENT: StoredBefore = {
	hidden: new Map(),
	latestContent: "",
	agentWrote: false,
};

/** Confere o texto e separa os dados pessoais. O que volta em `content` pode ser lido por agente. */
export function toStoredContent(
	content: string,
	authorKind: "user" | "agent",
	{ hidden, latestContent, agentWrote }: StoredBefore = NEW_DOCUMENT,
): { content: string; hidden: Record<string, string> } {
	const text = cleanContent(content);
	if (authorKind === "agent") assertFewMarkers(text);
	const stored = authorKind === "agent" ? hideAgentText(text, hidden) : null;
	const complete = normalizeContent(revealPersonalData(text, hidden));
	const { content: safe, added } =
		stored ??
		hidePersonText(complete, hidden, agentWrote ? latestContent : null);
	return { content: safe, hidden: Object.fromEntries(added) };
}
