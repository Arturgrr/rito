import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import { SyncRunRepository } from "../../repositories/sync-run-repository.ts";
import type { LoadSyncOverviewUseCase } from "./loadSyncOverview-usecase.ts";
import type { ReconcileSyncTargetsUseCase } from "./reconcileSyncTargets-usecase.ts";
import { updateSourceAlerts } from "./source-alerts.ts";

const KEEP_RUNS_MS = 90 * 86_400_000;

/** Roda separado das consultas: percebe atraso mesmo se elas nunca mais rodarem. */
export class WatchCourtSyncUseCase {
	readonly #db: ModuleDb;
	readonly #reconcileSyncTargets: ReconcileSyncTargetsUseCase;
	readonly #loadSyncOverview: LoadSyncOverviewUseCase;
	readonly #clock: Clock;

	constructor(deps: {
		db: ModuleDb;
		reconcileSyncTargets: ReconcileSyncTargetsUseCase;
		loadSyncOverview: LoadSyncOverviewUseCase;
		clock: Clock;
	}) {
		this.#db = deps.db;
		this.#reconcileSyncTargets = deps.reconcileSyncTargets;
		this.#loadSyncOverview = deps.loadSyncOverview;
		this.#clock = deps.clock;
	}

	async execute(ctx: RequestContext): Promise<void> {
		const expected = await this.#reconcileSyncTargets.execute(ctx);
		const { sources } = await this.#loadSyncOverview.execute(ctx);
		for (const status of sources) {
			const now = this.#clock.now();
			await this.#db.run(ctx, (uow) =>
				updateSourceAlerts(ctx, uow, status, now),
			);
		}
		const limit = new Date(this.#clock.now().getTime() - KEEP_RUNS_MS);
		await this.#db.run(ctx, ({ tx }) =>
			new SyncRunRepository(tx).deleteStartedBefore(limit),
		);
		if (expected.error) throw expected.error;
	}
}
