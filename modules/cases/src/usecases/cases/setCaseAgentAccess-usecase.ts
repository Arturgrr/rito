import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { caseLabel, lockCase, requireCase } from "./case-rules.ts";
import type { CaseViews } from "./case-views.ts";

/** Única ação que deixa um agente de IA ver um caso com segredo de justiça. */
export class SetCaseAgentAccessUseCase {
	readonly #db: ModuleDb;
	readonly #views: CaseViews;

	constructor(deps: { db: ModuleDb; views: CaseViews }) {
		this.#db = deps.db;
		this.#views = deps.views;
	}

	async execute(ctx: RequestContext, id: string, allowed: boolean) {
		assertHuman(ctx, "case.set_agent_access");
		const loaded = await this.#db.run(ctx, async ({ tx, audit }) => {
			const cases = new CaseRepository(tx, ctx);
			await lockCase(cases, id);
			const current = await requireCase(cases, id);
			const hasSealed = current.proceedings.some(({ sealed }) => sealed);
			// Sem segredo hoje, "liberar" volta ao padrão: um segredo que surgir depois ainda esconde o caso.
			const whenAllowed = hasSealed ? "released" : "default";
			await cases.update(id, {
				agentAccess: allowed ? whenAllowed : "blocked",
			});
			const title = caseLabel(current.row.title);
			await audit({
				action: allowed ? "case.agent_released" : "case.agent_blocked",
				entityType: "case",
				entityId: id,
				summary: allowed
					? `Caso ${title} liberado para agentes de IA${hasSealed ? ", mesmo com segredo de justiça" : ""}.`
					: `Caso ${title} escondido dos agentes de IA.`,
			});
			return requireCase(cases, id);
		});
		return this.#views.detail(ctx, loaded);
	}
}
