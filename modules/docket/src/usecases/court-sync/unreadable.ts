import { hashOf } from "../notices/content-hash.ts";
import { storable } from "../notices/plain-text.ts";

/** O que uma pessoa precisa conferir. `raw` é o registro como veio do tribunal. */
export interface ItemToCheck {
	externalKey: string;
	reason: string;
	raw: string;
}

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
