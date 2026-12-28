import type { TenantSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { OrganizationRepository } from "../../repositories/organization-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";

/** Escritórios para as rotinas automáticas, que rodam sem ninguém conectado. */
export class ListActiveTenantsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(): Promise<TenantSummary[]> {
		return this.#db.run(anonymousContext(), ({ tx }) =>
			new OrganizationRepository(tx).listAll(),
		);
	}
}
