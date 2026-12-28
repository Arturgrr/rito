import type { ModuleDb } from "@rito/db";
import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import {
	type ClientFilter,
	ClientRepository,
} from "../../repositories/client-repository.ts";
import { toClientSearch } from "./client-search.ts";
import { toClientSummary } from "./client-views.ts";

export class ListClientsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		input: {
			query?: string | undefined;
			archived: ClientFilter["archived"];
			page: number;
			pageSize: number;
		},
	) {
		assertNotAgent(ctx, "client.list");
		const { query, archived, page, pageSize } = input;
		return this.#db.run(ctx, async ({ tx }) => {
			const { rows, total } = await new ClientRepository(tx).list(
				{ archived, search: query ? toClientSearch(ctx, query) : undefined },
				{ page, pageSize },
			);
			return {
				items: rows.map((row) => ({
					...toClientSummary(ctx, row),
					email: row.email,
					phone: row.phone,
				})),
				total,
				page,
				pageSize,
			};
		});
	}
}
