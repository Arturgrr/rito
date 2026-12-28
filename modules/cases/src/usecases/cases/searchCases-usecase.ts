import type { CaseSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { Logger, RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import type { SearchClientsUseCase } from "../clients/searchClients-usecase.ts";
import { toCaseSearch } from "./case-search.ts";
import { toCaseSummary } from "./case-views.ts";

export class SearchCasesUseCase {
	readonly #db: ModuleDb;
	readonly #search: { searchClients: SearchClientsUseCase; logger: Logger };

	constructor(deps: {
		db: ModuleDb;
		searchClients: SearchClientsUseCase;
		logger: Logger;
	}) {
		this.#db = deps.db;
		this.#search = deps;
	}

	async execute(
		ctx: RequestContext,
		query: string,
		limit: number,
	): Promise<CaseSummary[]> {
		const search = await toCaseSearch(ctx, query, this.#search);
		const loaded = await this.#db.run(ctx, ({ tx }) =>
			new CaseRepository(tx, ctx).search(search, limit),
		);
		return loaded.map((item) => toCaseSummary(ctx, item));
	}
}
