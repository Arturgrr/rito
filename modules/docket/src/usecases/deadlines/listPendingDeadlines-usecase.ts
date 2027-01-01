import type { CasesApi, DeadlineSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { CivilDate, RequestContext } from "@rito/module-kit";
import { PENDING } from "../../repositories/deadline-repository.ts";
import { summarizeDeadlines } from "./deadline-summaries.ts";

interface Deps {
	db: ModuleDb;
	cases: CasesApi;
}

/** Propostos e em aberto que podem vencer até a data, incluindo os vencidos. */
export class ListPendingDeadlinesUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		{ until }: { until: CivilDate },
	): Promise<DeadlineSummary[]> {
		return summarizeDeadlines(this.#deps, ctx, { status: PENDING, to: until });
	}
}
