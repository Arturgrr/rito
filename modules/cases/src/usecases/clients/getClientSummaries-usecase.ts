import type { ClientSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { toClientSummary } from "./client-views.ts";

export class GetClientSummariesUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		ids: readonly string[],
	): Promise<ClientSummary[]> {
		if (ids.length === 0) return [];
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new ClientRepository(tx).findByIds(ids),
		);
		return rows.map((row) => toClientSummary(ctx, row));
	}
}
