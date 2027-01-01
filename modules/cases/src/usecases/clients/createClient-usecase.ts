import { clientCreated } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { shortLabel } from "../text.ts";
import {
	assertTaxIdIsFree,
	type ClientInput,
	parseTaxId,
	rethrowDuplicateTaxId,
	searchableName,
} from "./client-rules.ts";
import { toClientDetail } from "./client-views.ts";

export class CreateClientUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, data: ClientInput) {
		assertHuman(ctx, "client.create");
		const document = parseTaxId(data.kind, data.document);
		return this.#db
			.run(ctx, async ({ tx, publish, audit }) => {
				const clients = new ClientRepository(tx);
				await assertTaxIdIsFree(clients, document);
				const client = await clients.create({
					...data,
					document,
					searchName: searchableName(data.name),
					tenantId: ctx.tenantId,
				});
				await publish(clientCreated, { clientId: client.id });
				await audit({
					action: "client.created",
					entityType: "client",
					entityId: client.id,
					summary: `Cliente ${shortLabel(client.name)} cadastrado.`,
				});
				return toClientDetail(client, []);
			})
			.catch(rethrowDuplicateTaxId);
	}
}
