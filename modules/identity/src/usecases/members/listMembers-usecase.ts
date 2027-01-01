import type { Member } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { OrganizationRepository } from "../../repositories/organization-repository.ts";
import { toRole } from "../role.ts";

export class ListMembersUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext): Promise<Member[]> {
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new OrganizationRepository(tx).listMembers(ctx.tenantId),
		);
		return rows.map((row) => ({ ...row, role: toRole(row.role) }));
	}
}
