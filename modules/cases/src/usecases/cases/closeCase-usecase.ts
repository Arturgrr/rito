import { caseClosed } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { caseLabel, requireCase } from "./case-rules.ts";
import type { CaseViews } from "./case-views.ts";

export class CloseCaseUseCase {
	readonly #db: ModuleDb;
	readonly #views: CaseViews;

	constructor(deps: { db: ModuleDb; views: CaseViews }) {
		this.#db = deps.db;
		this.#views = deps.views;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "case.close");
		const loaded = await this.#db.run(ctx, async ({ tx, publish, audit }) => {
			const cases = new CaseRepository(tx, ctx);
			const closed = await cases.close(id, new Date());
			if (!closed) {
				await requireCase(cases, id);
				throw new AppError("conflict", "Este caso já está encerrado.");
			}
			await publish(caseClosed, { caseId: id });
			await audit({
				action: "case.closed",
				entityType: "case",
				entityId: id,
				summary: `Caso ${caseLabel(closed.title)} encerrado.`,
			});
			return requireCase(cases, id);
		});
		return this.#views.detail(ctx, loaded);
	}
}
