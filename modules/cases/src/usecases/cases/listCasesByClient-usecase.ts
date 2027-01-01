import type { CaseSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { toCaseSummary } from "./case-views.ts";

export class ListCasesByClientUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, clientId: string): Promise<CaseSummary[]> {
		const loaded = await this.#db.run(ctx, ({ tx }) =>
			new CaseRepository(tx, ctx).findByClient(clientId),
		);
		return loaded.map((item) => toCaseSummary(ctx, item));
	}
}
