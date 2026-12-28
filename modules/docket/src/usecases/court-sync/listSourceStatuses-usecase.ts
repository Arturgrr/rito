import type { SyncStatus } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import type { LoadSyncOverviewUseCase } from "./loadSyncOverview-usecase.ts";
import { toSyncStatus } from "./sync-status.ts";

/** Diz, por fonte, se dá para confiar que não há publicação nova. */
export class ListSourceStatusesUseCase {
	readonly #loadSyncOverview: LoadSyncOverviewUseCase;

	constructor(deps: { loadSyncOverview: LoadSyncOverviewUseCase }) {
		this.#loadSyncOverview = deps.loadSyncOverview;
	}

	async execute(ctx: RequestContext): Promise<SyncStatus[]> {
		const { sources } = await this.#loadSyncOverview.execute(ctx);
		return sources.map(toSyncStatus);
	}
}
