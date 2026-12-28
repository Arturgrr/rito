import type { TenantSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { notFound, type RequestContext } from "@rito/module-kit";
import { OrganizationRepository } from "../../repositories/organization-repository.ts";

export class GetTenantUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext): Promise<TenantSummary> {
		const tenant = await this.#db.run(ctx, ({ tx }) =>
			new OrganizationRepository(tx).findById(ctx.tenantId),
		);
		if (!tenant) throw notFound("Escritório");
		return tenant;
	}
}
