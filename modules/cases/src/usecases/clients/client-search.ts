import type { RequestContext } from "@rito/module-kit";
import type { ClientSearch } from "../../repositories/client-repository.ts";
import { normalize } from "../text.ts";
import { compactTaxId } from "./tax-id.ts";

/** Agente só acha pelo documento inteiro: com pedaços daria para descobrir o CPF um número por vez. */
export function toClientSearch(
	ctx: RequestContext,
	query: string,
): ClientSearch {
	const words = normalize(query).split(" ").filter(Boolean).slice(0, 10);
	const value = compactTaxId(query);
	if (ctx.actor.kind === "agent") {
		return { words, document: { value, match: "whole" } };
	}
	const looksLikeTaxId = value.length >= 3 && /\d/.test(value);
	return {
		words,
		document: looksLikeTaxId ? { value, match: "part" } : undefined,
	};
}
