import type { ClientSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { toClientSearch } from "./client-search.ts";
import { toClientSummary } from "./client-views.ts";

/** Inclui arquivados, depois dos ativos: caso antigo ainda precisa ser achado pelo cliente. */
export class SearchClientsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		query: string,
		limit: number,
	): Promise<ClientSummary[]> {
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new ClientRepository(tx).search(toClientSearch(ctx, query), limit),
		);
		return rows.map((row) => toClientSummary(ctx, row));
	}
}
