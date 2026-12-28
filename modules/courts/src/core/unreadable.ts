import { createHash } from "node:crypto";
import { storable } from "./plain-text.ts";

/** O que uma pessoa precisa conferir. `raw` é o registro como veio do tribunal. */
export interface ItemToCheck {
	externalKey: string;
	reason: string;
	raw: string;
}

export const hashOf = (...parts: (string | null)[]) =>
	createHash("sha256").update(JSON.stringify(parts)).digest("hex");

export function unreadableItem(
	raw: unknown,
	reason: string,
	key: string | null,
): ItemToCheck {
	const text = storable(JSON.stringify(raw) ?? "null");
	return {
		externalKey: key ? storable(key) : hashOf(text),
		reason,
		raw: text.slice(0, 50_000),
	};
}
