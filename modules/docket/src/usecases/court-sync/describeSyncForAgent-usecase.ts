import type { RequestContext } from "@rito/module-kit";
import type { LoadSyncOverviewUseCase } from "./loadSyncOverview-usecase.ts";
import { freshnessOf } from "./sync-freshness.ts";
import { toSyncStatus } from "./sync-status.ts";

export class DescribeSyncForAgentUseCase {
	readonly #loadSyncOverview: LoadSyncOverviewUseCase;

	constructor(deps: { loadSyncOverview: LoadSyncOverviewUseCase }) {
		this.#loadSyncOverview = deps.loadSyncOverview;
	}

	async execute(ctx: RequestContext) {
		const overview = await this.#loadSyncOverview.execute(ctx);
		const sources = overview.sources.map(toSyncStatus);
		return {
			coverage: overview.coverage,
			sources,
			freshness: freshnessOf(sources),
		};
	}
}
