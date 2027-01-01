import { civilDate, defineEvent, type RequestContext } from "@rito/module-kit";
import { z } from "zod";

/** 20 dígitos, sem pontuação. A validação do dígito verificador fica no módulo `cases`. */
export const cnjNumber = z.string().regex(/^\d{20}$/);

/** Sigla do tribunal como o DJEN e o DataJud usam: `TJMG`, `TRT3`, `TRF6`, `STJ`. */
export const courtCode = z.string().regex(/^[A-Z]{2,5}\d{0,2}$/);

export const caseArea = z.enum([
	"civil",
	"family",
	"succession",
	"consumer",
	"labor",
	"social_security",
	"criminal",
	"tax",
	"business",
	"administrative",
	"real_estate",
	"other",
]);
export const caseStatus = z.enum(["prospect", "active", "suspended", "closed"]);

export interface ProceedingSummary {
	id: string;
	caseId: string;
	cnjNumber: string;
	courtCode: string;
	/** Segredo de justiça. */
	sealed: boolean;
	monitored: boolean;
}

/** `Case` é o caso do escritório (existe antes do processo). `Proceeding` é o processo com número CNJ. */
export interface CaseSummary {
	id: string;
	title: string;
	area: z.output<typeof caseArea>;
	status: z.output<typeof caseStatus>;
	clientIds: string[];
	proceedings: ProceedingSummary[];
}

export const movement = z.object({
	/** Identifica o andamento na origem, para não gravar duas vezes. */
	externalId: z.string().max(200),
	occurredAt: z.iso.datetime({ offset: true }),
	code: z.number().int().nullable(),
	title: z.string().max(500),
	detail: z.string().max(20_000).nullable(),
});
export type Movement = z.output<typeof movement>;
export const movementSource = z.enum(["datajud", "eproc", "pje", "manual"]);

/**
 * Casos com segredo de justiça só aparecem para agente de IA se uma pessoa liberou o caso. Todas as
 * consultas abaixo já aplicam isso quando `ctx.actor.kind === "agent"`: o caso some, como se não existisse.
 */
export interface CasesApi {
	getByIds(ctx: RequestContext, ids: readonly string[]): Promise<CaseSummary[]>;
	/** Lança `not_found` se não existir neste escritório (ou se estiver oculto para o agente). */
	require(ctx: RequestContext, id: string): Promise<CaseSummary>;
	search(
		ctx: RequestContext,
		query: string,
		limit: number,
	): Promise<CaseSummary[]>;
	listByClient(ctx: RequestContext, clientId: string): Promise<CaseSummary[]>;
	findProceedingByCnj(
		ctx: RequestContext,
		cnj: string,
	): Promise<ProceedingSummary | null>;
	listMonitoredProceedings(ctx: RequestContext): Promise<ProceedingSummary[]>;
	/**
	 * O tribunal indicou segredo de justiça. Só fecha o acesso, nunca abre: esconde o caso dos agentes e
	 * cancela liberação anterior. Idempotente. Liberar de novo é decisão de uma pessoa.
	 */
	markProceedingSealed(
		ctx: RequestContext,
		proceedingId: string,
	): Promise<void>;
	/** Idempotente por `externalId` + origem. Devolve quantos eram novos. */
	appendMovements(
		ctx: RequestContext,
		input: {
			proceedingId: string;
			source: z.output<typeof movementSource>;
			movements: readonly Movement[];
		},
	): Promise<{ added: number }>;
}

export const caseCreated = defineEvent(
	"cases.case_created",
	z.object({ caseId: z.uuid() }),
);
export const caseClosed = defineEvent(
	"cases.case_closed",
	z.object({ caseId: z.uuid() }),
);
export const proceedingRegistered = defineEvent(
	"cases.proceeding_registered",
	z.object({ proceedingId: z.uuid(), caseId: z.uuid(), cnjNumber, courtCode }),
);
export const movementsAdded = defineEvent(
	"cases.movements_added",
	z.object({
		proceedingId: z.uuid(),
		caseId: z.uuid(),
		cnjNumber,
		source: movementSource,
		count: z.number().int(),
		latestTitle: z.string(),
		latestOn: civilDate,
	}),
);
