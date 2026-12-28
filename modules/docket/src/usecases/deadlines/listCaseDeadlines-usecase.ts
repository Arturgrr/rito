import type { CasesApi, DeadlineSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { summarizeDeadlines } from "./deadline-summaries.ts";

interface Deps {
	db: ModuleDb;
	cases: CasesApi;
}

export class ListCaseDeadlinesUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		caseId: string,
	): Promise<DeadlineSummary[]> {
		return summarizeDeadlines(this.#deps, ctx, { caseId });
	}
}
