import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { shortLabel } from "../text.ts";
import { type ClientContactInput, requireClient } from "./client-rules.ts";
import { toClientContact } from "./client-views.ts";

/** Substitui todos os dados do contato: o que não vier fica vazio. */
export class UpdateClientContactUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		clientId: string,
		contactId: string,
		data: ClientContactInput,
	) {
		assertHuman(ctx, "client_contact.update");
		return this.#db.run(ctx, async ({ tx, audit }) => {
			const clients = new ClientRepository(tx);
			const contact = await clients.updateContact(clientId, contactId, {
				name: data.name,
				relationship: data.relationship ?? null,
				phone: data.phone ?? null,
				email: data.email ?? null,
				notes: data.notes ?? null,
			});
			if (!contact) throw notFound("Contato");
			const client = await requireClient(clients, clientId);
			await audit({
				action: "client_contact.updated",
				entityType: "client",
				entityId: clientId,
				summary: `Contato do cliente ${shortLabel(client.name)} alterado.`,
			});
			return toClientContact(contact);
		});
	}
}
