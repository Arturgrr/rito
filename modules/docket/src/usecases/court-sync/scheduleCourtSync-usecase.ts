import type { ModuleDb } from "@rito/db";
import type { JobQueue, RequestContext } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import { SyncCursorRepository } from "../../repositories/sync-cursor-repository.ts";
import type { ReportPendingSecrecyUseCase } from "../notices/reportPendingSecrecy-usecase.ts";
import { claimFilter } from "./claim-filter.ts";
import type { ReconcileSyncTargetsUseCase } from "./reconcileSyncTargets-usecase.ts";
import { syncJobs } from "./sync-jobs.ts";

/** Atualiza os alvos e põe na fila o que está na hora. */
export class ScheduleCourtSyncUseCase {
	readonly #db: ModuleDb;
	readonly #reconcileSyncTargets: ReconcileSyncTargetsUseCase;
	readonly #reportPendingSecrecy: ReportPendingSecrecyUseCase;
	readonly #jobs: JobQueue;
	readonly #clock: Clock;

	constructor(deps: {
		db: ModuleDb;
		reconcileSyncTargets: ReconcileSyncTargetsUseCase;
		reportPendingSecrecy: ReportPendingSecrecyUseCase;
		jobs: JobQueue;
		clock: Clock;
	}) {
		this.#db = deps.db;
		this.#reconcileSyncTargets = deps.reconcileSyncTargets;
		this.#reportPendingSecrecy = deps.reportPendingSecrecy;
		this.#jobs = deps.jobs;
		this.#clock = deps.clock;
	}

	async execute(ctx: RequestContext, force: boolean): Promise<void> {
		const expected = await this.#reconcileSyncTargets.execute(ctx);
		await this.#reportPendingSecrecy.execute(ctx);
		const due = await this.#db.run(ctx, ({ tx }) =>
			new SyncCursorRepository(tx).listClaimable(
				claimFilter(this.#clock.now(), force),
			),
		);
		for (const cursor of due) {
			await this.#jobs.enqueue(
				ctx,
				syncJobs[cursor.source],
				{ cursorId: cursor.id, force },
				{ singletonKey: cursor.id },
			);
		}
		// O que deu para listar já está na fila; o erro sobe para a rotina tentar de novo.
		if (expected.error) throw expected.error;
	}
}
