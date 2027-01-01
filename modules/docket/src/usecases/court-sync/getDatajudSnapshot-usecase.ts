import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { DatajudSnapshotRepository } from "../../repositories/datajud-snapshot-repository.ts";

/** Última consulta do processo ao DataJud. */
export class GetDatajudSnapshotUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, proceedingId: string) {
		assertHuman(ctx, "datajud_snapshot.read");
		const row = await this.#db.run(ctx, ({ tx }) =>
			new DatajudSnapshotRepository(tx).findByProceeding(proceedingId),
		);
		if (!row) throw notFound("Consulta deste processo ao DataJud");
		return {
			...row,
			latestMovementAt: row.latestMovementAt?.toISOString() ?? null,
			sourceUpdatedAt: row.sourceUpdatedAt?.toISOString() ?? null,
			checkedAt: row.checkedAt.toISOString(),
		};
	}
}
