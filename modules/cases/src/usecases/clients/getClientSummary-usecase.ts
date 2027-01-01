import type { ClientSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { requireClient } from "./client-rules.ts";
import { toClientSummary } from "./client-views.ts";

export class GetClientSummaryUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string): Promise<ClientSummary> {
		const row = await this.#db.run(ctx, ({ tx }) =>
			requireClient(new ClientRepository(tx), id),
		);
		return toClientSummary(ctx, row);
	}
}
