import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { requireCase } from "./case-rules.ts";
import type { CaseViews } from "./case-views.ts";

export class GetCaseUseCase {
	readonly #db: ModuleDb;
	readonly #views: CaseViews;

	constructor(deps: { db: ModuleDb; views: CaseViews }) {
		this.#db = deps.db;
		this.#views = deps.views;
	}

	async execute(ctx: RequestContext, id: string) {
		const loaded = await this.#db.run(ctx, ({ tx }) =>
			requireCase(new CaseRepository(tx, ctx), id),
		);
		return this.#views.detail(ctx, loaded);
	}
}
