import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { shortLabel } from "../text.ts";
import { loadClientDetail, requireClient } from "./client-rules.ts";

export class UnarchiveClientUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "client.unarchive");
		return this.#db.run(ctx, async ({ tx, audit }) => {
			const clients = new ClientRepository(tx);
			const client = await clients.unarchive(id);
			if (!client) {
				await requireClient(clients, id);
				throw new AppError("conflict", "Este cliente não está arquivado.");
			}

			await audit({
				action: "client.unarchived",
				entityType: "client",
				entityId: id,
				summary: `Cliente ${shortLabel(client.name)} voltou para a lista de ativos.`,
			});
			return loadClientDetail(clients, id);
		});
	}
}
