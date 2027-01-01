import type { ModuleDb } from "@rito/db";
import type { Role } from "@rito/module-kit";
import { OrganizationRepository } from "../../repositories/organization-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";
import { toRole } from "../role.ts";

export interface Membership {
	tenantId: string;
	tenantName: string;
	role: Role;
}

/** Vínculo da pessoa com o escritório pedido ou, sem pedir, com o primeiro dela. */
export class GetMembershipUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		userId: string,
		tenantId?: string | null,
	): Promise<Membership | null> {
		const rows = await this.#db.run(anonymousContext(), ({ tx }) =>
			new OrganizationRepository(tx).listMembershipsOf(userId),
		);
		const chosen = tenantId
			? rows.find((row) => row.tenantId === tenantId)
			: rows[0];
		return chosen ? { ...chosen, role: toRole(chosen.role) } : null;
	}
}
