import type { RequestContext } from "@rito/module-kit";
import { and, eq, exists, not, or, type SQL, sql } from "drizzle-orm";
import { alias, QueryBuilder } from "drizzle-orm/pg-core";
import { cases, proceedings } from "../database/schema/index.ts";

type AgentAccess = typeof cases.$inferSelect.agentAccess;

/** Caso com qualquer processo em segredo só aparece para agente se uma pessoa liberou. */
export function isVisibleToAgents(
	agentAccess: AgentAccess,
	ofCase: readonly { sealed: boolean }[],
): boolean {
	if (agentAccess === "default") return !ofCase.some(({ sealed }) => sealed);
	return agentAccess === "released";
}

/**
 * A mesma regra em SQL. TODA consulta que parte de `cases` leva esta condição; as outras tabelas
 * (processo, andamento, anotação) só são lidas por junção com ela ou depois de conferir o caso.
 */
export function visibleTo(ctx: RequestContext): SQL | undefined {
	if (ctx.actor.kind !== "agent") return undefined;
	const sealedProceeding = alias(proceedings, "sealed_proceeding");
	const hasSealed = exists(
		new QueryBuilder()
			.select({ one: sql`1` })
			.from(sealedProceeding)
			.where(
				and(
					eq(sealedProceeding.caseId, cases.id),
					eq(sealedProceeding.sealed, true),
				),
			),
	);
	return or(
		eq(cases.agentAccess, "released"),
		and(eq(cases.agentAccess, "default"), not(hasSealed)),
	);
}
