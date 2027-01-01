import type { ModuleDb } from "@rito/db";
import type { Logger, RequestContext } from "@rito/module-kit";
import {
	type CaseFilter,
	CaseRepository,
} from "../../repositories/case-repository.ts";
import type { SearchClientsUseCase } from "../clients/searchClients-usecase.ts";
import { toCaseSearch } from "./case-search.ts";
import type { CaseViews } from "./case-views.ts";

export class ListCasesUseCase {
	readonly #db: ModuleDb;
	readonly #views: CaseViews;
	readonly #search: { searchClients: SearchClientsUseCase; logger: Logger };

	constructor(deps: {
		db: ModuleDb;
		views: CaseViews;
		searchClients: SearchClientsUseCase;
		logger: Logger;
	}) {
		this.#db = deps.db;
		this.#views = deps.views;
		this.#search = deps;
	}

	async execute(
		ctx: RequestContext,
		input: Omit<CaseFilter, "search"> & {
			query?: string | undefined;
			page: number;
			pageSize: number;
		},
	) {
		const { query, page, pageSize, ...filter } = input;
		const search = query
			? await toCaseSearch(ctx, query, this.#search)
			: undefined;
		const { loaded, total } = await this.#db.run(ctx, ({ tx }) =>
			new CaseRepository(tx, ctx).list(
				{ ...filter, search },
				{ page, pageSize },
			),
		);
		return {
			items: await this.#views.list(ctx, loaded),
			total,
			page,
			pageSize,
		};
	}
}
