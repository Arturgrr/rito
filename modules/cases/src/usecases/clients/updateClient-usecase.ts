import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { shortLabel } from "../text.ts";
import {
	assertTaxIdIsFree,
	type ClientInput,
	FIELD_LABELS,
	loadClientDetail,
	parseTaxId,
	requireClient,
	rethrowDuplicateTaxId,
	searchableName,
} from "./client-rules.ts";

const FIELDS = Object.keys(FIELD_LABELS) as (keyof ClientInput)[];

export class UpdateClientUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string, patch: Partial<ClientInput>) {
		assertHuman(ctx, "client.update");
		return this.#db
			.run(ctx, async ({ tx, audit }) => {
				const clients = new ClientRepository(tx);
				const current = await requireClient(clients, id, { lock: true });
				const next = {
					...patch,
					// Trocar só o tipo também invalida o documento que já estava gravado.
					document: parseTaxId(
						patch.kind ?? current.kind,
						patch.document === undefined ? current.document : patch.document,
					),
				};
				const changed = FIELDS.filter(
					(field) =>
						next[field] !== undefined && next[field] !== current[field],
				);
				if (changed.length > 0) {
					const name = patch.name ?? current.name;
					if (changed.includes("document")) {
						await assertTaxIdIsFree(clients, next.document, id);
					}
					await clients.update(id, {
						...next,
						searchName: searchableName(name),
					});
					await audit({
						action: "client.updated",
						entityType: "client",
						entityId: id,
						summary: `Cadastro do cliente ${shortLabel(name)} alterado: ${changed
							.map((field) => FIELD_LABELS[field])
							.join(", ")}.`,
					});
				}
				return loadClientDetail(clients, id);
			})
			.catch(rethrowDuplicateTaxId);
	}
}
