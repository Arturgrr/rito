import {
	type OabRegistration,
	oabRegistration,
	oabRegistrationAdded,
} from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertRole,
	type RequestContext,
} from "@rito/module-kit";
import { OabRegistrationRepository } from "../../repositories/oab-registration-repository.ts";

export class AddOabRegistrationUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		data: Pick<OabRegistration, "lawyerName" | "number" | "state">,
	): Promise<OabRegistration> {
		assertHuman(ctx, "oab_registration.create");
		assertRole(ctx, ["owner", "admin"]);
		const { userId } = ctx.actor;
		return this.#db.run(ctx, async ({ tx, publish, audit }) => {
			const row = await new OabRegistrationRepository(tx).create({
				...data,
				tenantId: ctx.tenantId,
				userId,
			});
			if (!row) throw new AppError("conflict", "Esta OAB já está cadastrada.");
			const created = oabRegistration.parse(row);
			await publish(oabRegistrationAdded, {
				registrationId: created.id,
				number: created.number,
				state: created.state,
			});
			await audit({
				action: "oab_registration.created",
				entityType: "oab_registration",
				entityId: created.id,
				summary: `OAB ${created.state} ${created.number} passou a ser monitorada.`,
			});
			return created;
		});
	}
}
