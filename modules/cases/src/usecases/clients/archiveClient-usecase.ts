import { clientArchived } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { shortLabel } from "../text.ts";
import { loadClientDetail, requireClient } from "./client-rules.ts";

export class ArchiveClientUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "client.archive");
		return this.#db.run(ctx, async ({ tx, publish, audit }) => {
			const clients = new ClientRepository(tx);
			const client = await clients.archive(id, new Date());
			if (!client) {
				await requireClient(clients, id);
				throw new AppError("conflict", "Este cliente já está arquivado.");
			}
			await publish(clientArchived, { clientId: id });
			await audit({
				action: "client.archived",
				entityType: "client",
				entityId: id,
				summary: `Cliente ${shortLabel(client.name)} arquivado.`,
			});
			return loadClientDetail(clients, id);
		});
	}
}
