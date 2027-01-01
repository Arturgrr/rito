import type { CaseSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { toCaseSummary } from "./case-views.ts";

export class GetCaseSummariesUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		ids: readonly string[],
	): Promise<CaseSummary[]> {
		if (ids.length === 0) return [];
		const loaded = await this.#db.run(ctx, ({ tx }) =>
			new CaseRepository(tx, ctx).findByIds(ids),
		);
		return loaded.map((item) => toCaseSummary(ctx, item));
	}
}
