import type { CaseSummary, ProceedingSummary } from "@rito/contracts";
import type { Transaction } from "@rito/db";
import { notFound, type RequestContext } from "@rito/module-kit";
import { and, asc, desc, eq, inArray, type SQL } from "drizzle-orm";
import {
	caseClients,
	cases,
	type movements,
	proceedings,
} from "../database/schema/index.ts";
import { isVisibleToAgents, visibleTo } from "./agent-visibility.ts";
import { textFor } from "./text.ts";

export type CaseRow = typeof cases.$inferSelect;
export type ProceedingRow = typeof proceedings.$inferSelect;
type MovementRow = typeof movements.$inferSelect;

export interface LoadedCase {
	row: CaseRow;
	clientIds: string[];
	proceedings: ProceedingRow[];
}

const NO_LIMIT = { limit: Number.MAX_SAFE_INTEGER, offset: 0 };

export async function loadCases(
	tx: Transaction,
	ctx: RequestContext,
	where: SQL | undefined,
	page: { limit: number; offset: number } = NO_LIMIT,
): Promise<LoadedCase[]> {
	const rows = await tx
		.select()
		.from(cases)
		.where(and(where, visibleTo(ctx)))
		.orderBy(desc(cases.updatedAt), desc(cases.id))
		.limit(page.limit)
		.offset(page.offset);
	if (rows.length === 0) return [];
	const ids = rows.map((row) => row.id);
	const links = await tx
		.select({ caseId: caseClients.caseId, clientId: caseClients.clientId })
		.from(caseClients)
		.where(inArray(caseClients.caseId, ids))
		.orderBy(asc(caseClients.id));
	const found = await tx
		.select()
		.from(proceedings)
		.where(inArray(proceedings.caseId, ids))
		.orderBy(asc(proceedings.id));
	return (
		rows
			.map((row) => ({
				row,
				clientIds: links
					.filter((link) => link.caseId === row.id)
					.map((link) => link.clientId),
				proceedings: found.filter((item) => item.caseId === row.id),
			}))
			// O processo pode ter virado sigiloso entre a consulta do caso e a dos processos.
			.filter(
				(item) =>
					ctx.actor.kind !== "agent" ||
					isVisibleToAgents(item.row.agentAccess, item.proceedings),
			)
	);
}

export async function requireCase(
	tx: Transaction,
	ctx: RequestContext,
	id: string,
): Promise<LoadedCase> {
	const [found] = await loadCases(tx, ctx, eq(cases.id, id));
	if (!found) throw notFound("Caso");
	return found;
}

/**
 * Trava o caso até o fim da transação. Liberar para agentes e marcar segredo de justiça passam os dois
 * por aqui: um não pode desfazer o outro sem ver.
 */
export async function lockCase(tx: Transaction, id: string): Promise<CaseRow> {
	const [row] = await tx
		.select()
		.from(cases)
		.where(eq(cases.id, id))
		.for("no key update");
	if (!row) throw notFound("Caso");
	return row;
}

/**
 * Trava o processo. Quem também precisa do caso trava o processo primeiro: assim ele não muda de caso
 * no meio da operação.
 */
export async function lockProceeding(
	tx: Transaction,
	id: string,
	strength: "no key update" | "update" = "no key update",
): Promise<ProceedingRow> {
	const [row] = await tx
		.select()
		.from(proceedings)
		.where(eq(proceedings.id, id))
		.for(strength);
	if (!row) throw notFound("Processo");
	return row;
}

/** Processos de casos que quem pede pode ver. */
export async function loadProceedings(
	tx: Transaction,
	ctx: RequestContext,
	where: SQL,
): Promise<ProceedingRow[]> {
	const rows = await tx
		.select({ proceeding: proceedings })
		.from(proceedings)
		.innerJoin(cases, eq(cases.id, proceedings.caseId))
		.where(and(where, visibleTo(ctx)))
		.orderBy(asc(proceedings.id));
	return rows.map((row) => row.proceeding);
}

export async function requireProceeding(
	tx: Transaction,
	ctx: RequestContext,
	id: string,
): Promise<ProceedingRow> {
	const [row] = await loadProceedings(tx, ctx, eq(proceedings.id, id));
	if (!row) throw notFound("Processo");
	return row;
}

export function toCaseSummary(
	ctx: RequestContext,
	{ row, clientIds, proceedings }: LoadedCase,
): CaseSummary {
	return {
		id: row.id,
		title: textFor(ctx).show(row.title),
		area: row.area,
		status: row.status,
		clientIds,
		proceedings: proceedings.map(toProceedingSummary),
	};
}

export function toProceedingSummary(row: ProceedingRow): ProceedingSummary {
	return {
		id: row.id,
		caseId: row.caseId,
		cnjNumber: row.cnjNumber,
		courtCode: row.courtCode,
		sealed: row.sealed,
		monitored: row.monitored,
	};
}

export function toProceedingDetail(row: ProceedingRow) {
	return {
		...toProceedingSummary(row),
		instance: row.instance,
		proceedingClass: row.proceedingClass,
		courtUnit: row.courtUnit,
		createdAt: row.createdAt.toISOString(),
	};
}

export function toMovement(ctx: RequestContext, row: MovementRow) {
	const text = textFor(ctx);
	return {
		id: row.id,
		proceedingId: row.proceedingId,
		source: row.source,
		occurredAt: row.occurredAt.toISOString(),
		code: row.code,
		title: text.show(row.title),
		detail: text.showNullable(row.detail),
	};
}
