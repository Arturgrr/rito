import { z } from "zod";
import { defineEvent } from "./events.ts";

/** Publicado por `uow.audit(...)`. O módulo `audit` assina e guarda a trilha. */
export const auditEntryRecorded = defineEvent(
	"audit.entry_recorded",
	z.object({
		module: z.string(),
		/** `entidade.verbo`, por exemplo `deadline.completed`. */
		action: z.string(),
		entityType: z.string(),
		entityId: z.string().nullable(),
		/** Frase curta em português. Sem CPF, senha nem teor de documento. */
		summary: z.string().max(500),
		requestId: z.string(),
	}),
);

export type AuditInput = {
	action: string;
	entityType: string;
	entityId: string | null;
	summary: string;
};
