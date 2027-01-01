import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import {
	type CourtClosureRecord,
	CourtClosureRepository,
} from "../../repositories/court-closure-repository.ts";

export class ListCourtClosuresUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		filter: { courtCode?: string | undefined },
	): Promise<CourtClosureRecord[]> {
		return this.#db.run(ctx, ({ tx }) =>
			new CourtClosureRepository(tx).list(filter),
		);
	}
}
