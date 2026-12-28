import { z } from "zod";
import { documentKind } from "../../usecases/documents/document-kind.ts";
import { content } from "./document-schemas.ts";

export const templateListItem = z.object({
	id: z.uuid(),
	name: z.string(),
	kind: documentKind,
});

export const templateView = z.object({
	id: z.uuid(),
	name: z.string(),
	kind: documentKind,
	content: z.string(),
	revision: z.number().int(),
	updatedAt: z.string(),
});

export const templateBody = z.object({
	name: z.string().trim().min(2).max(200),
	kind: documentKind,
	content,
});
