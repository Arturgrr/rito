import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { shortLabel } from "../text.ts";
import { type ClientContactInput, requireClient } from "./client-rules.ts";
import { toClientContact } from "./client-views.ts";

export class AddClientContactUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		clientId: string,
		data: ClientContactInput,
	) {
		assertHuman(ctx, "client_contact.create");
		return this.#db.run(ctx, async ({ tx, audit }) => {
			const clients = new ClientRepository(tx);
			const client = await requireClient(clients, clientId);
			const contact = await clients.addContact({
				...data,
				clientId,
				tenantId: ctx.tenantId,
			});
			await audit({
				action: "client_contact.created",
				entityType: "client",
				entityId: clientId,
				summary: `Contato adicionado ao cliente ${shortLabel(client.name)}.`,
			});
			return toClientContact(contact);
		});
	}
}
