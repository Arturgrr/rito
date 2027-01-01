import type { ModuleDb } from "@rito/db";
import { assertHuman, assertRole, type RequestContext } from "@rito/module-kit";
import {
	AuditEntryRepository,
	type AuditFilter,
} from "../../repositories/audit-entry-repository.ts";

export class ListAuditEntriesUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		input: AuditFilter & { page: number; pageSize: number },
	) {
		assertHuman(ctx, "audit_entry.list");
		assertRole(ctx, ["owner", "admin"]);
		const { page, pageSize, ...filter } = input;
		const { rows, total } = await this.#db.run(ctx, ({ tx }) =>
			new AuditEntryRepository(tx).list(filter, { page, pageSize }),
		);
		return {
			items: rows.map((row) => ({
				...row,
				occurredAt: row.occurredAt.toISOString(),
			})),
			total,
			page,
			pageSize,
		};
	}
}
