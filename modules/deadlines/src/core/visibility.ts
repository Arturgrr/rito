import type { CaseSummary, CasesApi } from "@rito/contracts";
import type { UnitOfWork } from "@rito/db";
import { hideTaxIds, type Logger, type RequestContext } from "@rito/module-kit";
import {
	and,
	inArray,
	isNotNull,
	isNull,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import { deadlines, tasks } from "../persistence/schema.ts";

/**
 * Casos sigilosos somem para o agente. Quem sabe quais são é o módulo de casos, então a lista de casos
 * citados aqui é conferida nele a cada leitura; se ele falhar, o agente não vê nada (o erro sobe).
 */
export async function agentVisibleCases(
	cases: CasesApi,
	ctx: RequestContext,
	run: <T>(work: (uow: UnitOfWork) => Promise<T>) => Promise<T>,
): Promise<string[] | "all"> {
	if (ctx.actor.kind !== "agent") return "all";
	const rows = await run(({ tx }) =>
		tx
			.select({ caseId: sql<string>`${deadlines.caseId}`.as("case_id") })
			.from(deadlines)
			.where(isNotNull(deadlines.caseId))
			.union(
				tx
					.select({ caseId: sql<string>`${tasks.caseId}`.as("case_id") })
					.from(tasks)
					.where(isNotNull(tasks.caseId)),
			),
	);
	if (rows.length === 0) return [];
	const visible = await cases.getByIds(
		ctx,
		rows.map((row) => row.caseId),
	);
	return visible.map((item) => item.id);
}

export function deadlineVisibility(visible: string[] | "all"): SQL | undefined {
	if (visible === "all") return undefined;
	return or(isNull(deadlines.caseId), inArray(deadlines.caseId, visible));
}

/** Tarefa ligada a prazo que o agente não vê por inteiro também some. Exige `leftJoin` com `deadlines`. */
export function taskVisibility(visible: string[] | "all"): SQL | undefined {
	if (visible === "all") return undefined;
	return and(
		or(isNull(tasks.caseId), inArray(tasks.caseId, visible)),
		or(
			isNull(tasks.deadlineId),
			inArray(deadlines.caseId, visible),
			and(isNull(deadlines.caseId), isNull(deadlines.noticeId)),
		),
	);
}

/**
 * Publicação sem caso no Rito: ninguém disse ainda se o processo é sigiloso. O agente sabe que há um
 * prazo e quando vence, mas não o conteúdo.
 */
export function isMaskedForAgent(
	ctx: RequestContext,
	row: { caseId: string | null; noticeId: string | null },
): boolean {
	return (
		ctx.actor.kind === "agent" && row.caseId === null && row.noticeId !== null
	);
}

/** Texto livre como quem pediu pode ver: para o agente, sem CPF nem CNPJ. */
export function textFor(ctx: RequestContext) {
	return <Value extends string | null>(text: Value): Value | string =>
		text !== null && ctx.actor.kind === "agent" ? hideTaxIds(text) : text;
}

/** Títulos para a tela. Se o módulo de casos falhar, o prazo aparece mesmo assim, sem o título. */
export async function caseTitles(
	cases: CasesApi,
	logger: Logger,
	ctx: RequestContext,
	ids: readonly (string | null)[],
): Promise<Map<string, string>> {
	const wanted = [...new Set(ids.filter((id) => id !== null))];
	if (wanted.length === 0) return new Map();
	let found: CaseSummary[] = [];
	try {
		found = await cases.getByIds(ctx, wanted);
	} catch (error) {
		logger.warn({ err: error }, "case titles unavailable");
	}
	return new Map(found.map((item) => [item.id, item.title]));
}
