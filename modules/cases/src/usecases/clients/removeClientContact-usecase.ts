import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { shortLabel } from "../text.ts";
import { requireClient } from "./client-rules.ts";

export class RemoveClientContactUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, clientId: string, contactId: string) {
		assertHuman(ctx, "client_contact.delete");
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const clients = new ClientRepository(tx);
			if (!(await clients.removeContact(clientId, contactId))) {
				throw notFound("Contato");
			}
			const client = await requireClient(clients, clientId);
			await audit({
				action: "client_contact.deleted",
				entityType: "client",
				entityId: clientId,
				summary: `Contato removido do cliente ${shortLabel(client.name)}.`,
			});
		});
	}
}
