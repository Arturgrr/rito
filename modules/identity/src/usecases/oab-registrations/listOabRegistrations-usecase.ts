import { type OabRegistration, oabRegistration } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { OabRegistrationRepository } from "../../repositories/oab-registration-repository.ts";

export class ListOabRegistrationsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext): Promise<OabRegistration[]> {
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new OabRegistrationRepository(tx).list(),
		);
		return rows.map((row) => oabRegistration.parse(row));
	}
}
