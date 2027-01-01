import { z } from "zod";
import { linkNames } from "./link-schemas.ts";

export const fileView = z.object({
	id: z.uuid(),
	caseId: z.uuid().nullable(),
	clientId: z.uuid().nullable(),
	name: z.string(),
	mediaType: z.string(),
	sizeBytes: z.number().int(),
	sha256: z.string(),
	uploadedByUserId: z.uuid(),
	createdAt: z.string(),
});

export const fileListItem = fileView.extend(linkNames);

/** Resposta em bytes: o Zod não confere, só documenta. */
export const binary = z.unknown().meta({
	type: "string",
	format: "binary",
	description: "Conteúdo do arquivo",
});
