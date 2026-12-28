import { defineEvent, type RequestContext } from "@rito/module-kit";
import { z } from "zod";

export const documentStatus = z.enum(["draft", "approved", "filed"]);

export interface DocumentSummary {
	id: string;
	title: string;
	status: z.output<typeof documentStatus>;
	caseId: string | null;
	updatedAt: string;
}

export interface DocumentsApi {
	listByCase(ctx: RequestContext, caseId: string): Promise<DocumentSummary[]>;
}

/** Rascunho criado por agente de IA, esperando revisão. */
export const agentDraftCreated = defineEvent(
	"documents.agent_draft_created",
	z.object({
		documentId: z.uuid(),
		title: z.string(),
		caseId: z.uuid().nullable(),
	}),
);

/** Aprovado ou apagado por uma pessoa: não há mais rascunho esperando revisão. */
export const documentReviewed = defineEvent(
	"documents.document_reviewed",
	z.object({
		documentId: z.uuid(),
		outcome: z.enum(["approved", "deleted"]),
	}),
);
