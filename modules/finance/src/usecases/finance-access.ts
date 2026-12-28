import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { assertRole, hideTaxIds, type RequestContext } from "@rito/module-kit";
import {
	type CaseVisibility,
	LinkedCaseRepository,
} from "../repositories/linked-case-repository.ts";

/** Dinheiro do escritório é assunto de dono e administrador, também para o agente que os representa. */
export function assertFinanceAccess(ctx: RequestContext): void {
	assertRole(ctx, ["owner", "admin"]);
}

/** Texto livre pode ter CPF ou CNPJ digitado; para agente de IA ele sai oculto. */
export function textFor(ctx: RequestContext, text: string): string {
	return ctx.actor.kind === "agent" ? hideTaxIds(text) : text;
}

/**
 * Filtro para o agente de IA: só lançamento sem caso ou de caso que o módulo `cases` mostra a
 * ele. Vai na consulta para os totais também não revelarem o que foi escondido.
 */
export async function caseVisibilityFor(
	deps: { db: ModuleDb; cases: CasesApi },
	ctx: RequestContext,
): Promise<CaseVisibility> {
	if (ctx.actor.kind !== "agent") return "all";
	const ids = await deps.db.run(ctx, ({ tx }) =>
		new LinkedCaseRepository(tx).listIds(),
	);
	const visible = ids.length > 0 ? await deps.cases.getByIds(ctx, ids) : [];
	return { onlyCaseIds: visible.map(({ id }) => id) };
}
