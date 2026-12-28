import type { CaseSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { requireCase } from "./case-rules.ts";
import { toCaseSummary } from "./case-views.ts";

export class GetCaseSummaryUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string): Promise<CaseSummary> {
		const loaded = await this.#db.run(ctx, ({ tx }) =>
			requireCase(new CaseRepository(tx, ctx), id),
		);
		return toCaseSummary(ctx, loaded);
	}
}
