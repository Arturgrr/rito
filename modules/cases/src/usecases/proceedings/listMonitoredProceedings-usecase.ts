import type { ProceedingSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { ProceedingRepository } from "../../repositories/proceeding-repository.ts";
import { toProceedingSummary } from "./proceeding-views.ts";

/** Inclui caso encerrado: só desligar o monitoramento para de consultar, para não perder publicação. */
export class ListMonitoredProceedingsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext): Promise<ProceedingSummary[]> {
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new ProceedingRepository(tx, ctx).findMonitored(),
		);
		return rows.map(toProceedingSummary);
	}
}
