import type { CaseSummary, CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { hideTaxIds, type Logger, type RequestContext } from "@rito/module-kit";
import {
	DeadlineRepository,
	type Visible,
} from "../../repositories/deadline-repository.ts";

/**
 * Casos sigilosos somem para o agente. Quem sabe quais são é o módulo de casos, então a lista de casos
 * citados aqui é conferida nele a cada leitura; se ele falhar, o agente não vê nada (o erro sobe).
 */
export async function visibleCases(
	{ db, cases }: { db: ModuleDb; cases: CasesApi },
	ctx: RequestContext,
): Promise<Visible> {
	if (ctx.actor.kind !== "agent") return "all";
	const ids = await db.run(ctx, ({ tx }) =>
		new DeadlineRepository(tx).listCitedCaseIds(),
	);
	if (ids.length === 0) return [];
	return cases.getByIds(ctx, ids);
}

/** Texto livre como quem pediu pode ver: para o agente, sem CPF nem CNPJ. */
export function textFor(ctx: RequestContext) {
	return <Value extends string | null>(text: Value): Value | string =>
		text !== null && ctx.actor.kind === "agent" ? hideTaxIds(text) : text;
}

/** Casos citados na tela. Se o módulo de casos falhar, o prazo aparece mesmo assim, sem o título. */
export async function citedCases(
	{ cases, logger }: { cases: CasesApi; logger: Logger },
	ctx: RequestContext,
	ids: readonly (string | null)[],
): Promise<Map<string, CaseSummary>> {
	const wanted = [...new Set(ids.filter((id) => id !== null))];
	if (wanted.length === 0) return new Map();
	let found: CaseSummary[] = [];
	try {
		found = await cases.getByIds(ctx, wanted);
	} catch (error) {
		logger.warn({ err: error }, "case details unavailable");
	}
	return new Map(found.map((item) => [item.id, item]));
}
