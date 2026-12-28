import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { caseLabel, requireCase } from "./case-rules.ts";
import type { CaseViews } from "./case-views.ts";

export class ReopenCaseUseCase {
	readonly #db: ModuleDb;
	readonly #views: CaseViews;

	constructor(deps: { db: ModuleDb; views: CaseViews }) {
		this.#db = deps.db;
		this.#views = deps.views;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "case.reopen");
		const loaded = await this.#db.run(ctx, async ({ tx, audit }) => {
			const cases = new CaseRepository(tx, ctx);
			const reopened = await cases.reopen(id);
			if (!reopened) {
				await requireCase(cases, id);
				throw new AppError("conflict", "Este caso não está encerrado.");
			}
			await audit({
				action: "case.reopened",
				entityType: "case",
				entityId: id,
				summary: `Caso ${caseLabel(reopened.title)} reaberto.`,
			});
			return requireCase(cases, id);
		});
		return this.#views.detail(ctx, loaded);
	}
}
