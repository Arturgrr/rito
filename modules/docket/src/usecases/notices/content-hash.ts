import { createHash } from "node:crypto";
import { normalized } from "./plain-text.ts";

export const hashOf = (...parts: (string | null)[]) =>
	createHash("sha256").update(JSON.stringify(parts)).digest("hex");

/** Igual para textos que só mudam em acento, maiúscula ou espaço. */
export const contentHashOf = (text: string) => hashOf(normalized(text));
