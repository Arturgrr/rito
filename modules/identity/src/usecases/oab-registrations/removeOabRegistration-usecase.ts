import type { ModuleDb } from "@rito/db";
import {
	assertHuman,
	assertRole,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { OabRegistrationRepository } from "../../repositories/oab-registration-repository.ts";

export class RemoveOabRegistrationUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string): Promise<void> {
		assertHuman(ctx, "oab_registration.delete");
		assertRole(ctx, ["owner", "admin"]);
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const removed = await new OabRegistrationRepository(tx).remove(id);
			if (!removed) throw notFound("OAB");
			await audit({
				action: "oab_registration.deleted",
				entityType: "oab_registration",
				entityId: id,
				summary: `OAB ${removed.state} ${removed.number} deixou de ser monitorada.`,
			});
		});
	}
}
