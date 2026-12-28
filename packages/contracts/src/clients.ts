import { defineEvent, type RequestContext } from "@rito/module-kit";
import { z } from "zod";

export const clientKind = z.enum(["person", "company"]);

export interface ClientSummary {
	id: string;
	kind: z.output<typeof clientKind>;
	name: string;
	/** CPF/CNPJ parcialmente oculto, para listas e para agentes. */
	maskedDocument: string | null;
	archived: boolean;
}

/** Qualificação completa, usada ao preencher peças. Nunca vai para agente de IA nem para log. */
export interface ClientQualification {
	id: string;
	kind: z.output<typeof clientKind>;
	name: string;
	document: string | null;
	identityCard: string | null;
	nationality: string | null;
	maritalStatus: string | null;
	occupation: string | null;
	email: string | null;
	phone: string | null;
	address: string | null;
}

export interface ClientsApi {
	getByIds(
		ctx: RequestContext,
		ids: readonly string[],
	): Promise<ClientSummary[]>;
	/** Lança `not_found` se não existir neste escritório. */
	require(ctx: RequestContext, id: string): Promise<ClientSummary>;
	getQualification(
		ctx: RequestContext,
		id: string,
	): Promise<ClientQualification>;
	search(
		ctx: RequestContext,
		query: string,
		limit: number,
	): Promise<ClientSummary[]>;
}

export const clientCreated = defineEvent(
	"clients.client_created",
	z.object({ clientId: z.uuid() }),
);
export const clientArchived = defineEvent(
	"clients.client_archived",
	z.object({ clientId: z.uuid() }),
);
