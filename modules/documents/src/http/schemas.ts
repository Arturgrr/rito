import { documentStatus } from "@rito/contracts";
import { civilDate } from "@rito/module-kit";
import { z } from "zod";
import { CONTENT_MAX_LENGTH } from "../core/content.ts";
import { FIELD_LABELS, isFieldName } from "../core/fields.ts";
import { DOCUMENT_KINDS } from "../database/schema/index.ts";

export const documentKind = z.enum(DOCUMENT_KINDS);
export const content = z.string().max(CONTENT_MAX_LENGTH);
export const title = z.string().trim().min(3).max(200);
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

const links = {
	caseId: z.uuid().nullable(),
	clientId: z.uuid().nullable(),
	proceedingId: z.uuid().nullable(),
	oabRegistrationId: z.uuid().nullable(),
};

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

const linkNames = {
	caseTitle: z.string().nullable(),
	clientName: z.string().nullable(),
};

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
