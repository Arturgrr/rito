import type { ProceedingSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { ProceedingRepository } from "../../repositories/proceeding-repository.ts";
import { onlyDigits } from "./cnj.ts";
import { toProceedingSummary } from "./proceeding-views.ts";

export class FindProceedingByCnjUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		cnj: string,
	): Promise<ProceedingSummary | null> {
		const row = await this.#db.run(ctx, ({ tx }) =>
			new ProceedingRepository(tx, ctx).findByCnj(onlyDigits(cnj)),
		);
		return row ? toProceedingSummary(row) : null;
	}
}
