import { documentStatus } from "@rito/contracts";
import { civilDate } from "@rito/module-kit";
import { z } from "zod";
import { CONTENT_MAX_LENGTH } from "../../usecases/documents/content.ts";
import { documentKind } from "../../usecases/documents/document-kind.ts";
import { FIELD_LABELS, isFieldName } from "../../usecases/documents/fields.ts";
import { linkNames, links } from "./link-schemas.ts";

export const content = z.string().max(CONTENT_MAX_LENGTH);
/** O limite do servidor é 1 MiB; uma peça longa em UTF-8 com escapes de JSON passa disso. */
export const TEXT_BODY_LIMIT = 2 * 1024 * 1024;
export const versionNumber = z.coerce.number().int().min(1);
export const versionQuery = z.object({ version: versionNumber.optional() });
const title = z.string().trim().min(3).max(200);
const authorKind = z
	.enum(["user", "agent"])
	.describe("`agent`: escrito por agente de IA.");

export const versionView = z.object({
	number: z.number().int(),
	authorKind,
	authorUserId: z.uuid(),
	agentClientId: z.string().nullable(),
	note: z.string().nullable(),
	createdAt: z.string(),
});

export const documentView = z.object({
	id: z.uuid(),
	title: z.string(),
	kind: documentKind,
	status: documentStatus,
	...links,
	createdByKind: authorKind,
	revision: z.number().int(),
	latestVersion: versionView,
	approval: z
		.object({
			version: z.number().int(),
			approvedAt: z.string(),
			userId: z.uuid(),
		})
		.nullable(),
	filing: z
		.object({
			filedOn: civilDate,
			protocolNumber: z.string(),
			userId: z.uuid(),
		})
		.nullable(),
	createdAt: z.string(),
	updatedAt: z.string(),
});

export const documentListItem = documentView.extend(linkNames);

export const documentWithContent = z.object({
	document: documentView,
	version: versionView,
	content: z.string(),
});

export const createDocumentBody = z.object({
	title,
	kind: documentKind,
	...z.object(links).partial().shape,
	content: content.optional(),
	templateId: z.uuid().optional(),
});

export const updateDocumentBody = z.object({
	revision: z.number().int().min(1),
	title: title.optional(),
	kind: documentKind.optional(),
	...z.object(links).partial().shape,
});

export const fieldView = z.object({
	field: z.enum(Object.keys(FIELD_LABELS).filter(isFieldName)),
	label: z.string(),
});

export const textPreviewView = z.object({
	/** Seguro para inserir na página: só marcas fixas, todo texto escapado. */
	html: z.string(),
	missingFields: z.array(fieldView.extend({ reason: z.string() })),
});

export const previewView = textPreviewView.extend({
	version: z.number().int(),
	approved: z.boolean(),
});

export const textPreviewBody = z.object({
	content,
	...z.object(links).partial().shape,
});
