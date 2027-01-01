import { assertHuman, type RequestContext } from "@rito/module-kit";
import type { LoadSyncOverviewUseCase } from "./loadSyncOverview-usecase.ts";
import { readThrough, targetStatus, toSyncStatus } from "./sync-status.ts";

/** A tela das consultas: fontes, alvos e pendências. */
export class GetCourtSyncStatusUseCase {
	readonly #loadSyncOverview: LoadSyncOverviewUseCase;

	constructor(deps: { loadSyncOverview: LoadSyncOverviewUseCase }) {
		this.#loadSyncOverview = deps.loadSyncOverview;
	}

	async execute(ctx: RequestContext) {
		assertHuman(ctx, "sync.details");
		const { sources, coverage, cursors, problems, now } =
			await this.#loadSyncOverview.execute(ctx);
		return {
			coverage,
			sources: sources.map(toSyncStatus),
			targets: cursors.map((cursor) => ({
				id: cursor.id,
				source: cursor.source,
				kind: cursor.targetKind,
				key: cursor.targetKey,
				status: targetStatus(cursor, now).status,
				coveredFrom: cursor.coveredFrom,
				coveredThrough: readThrough(cursor),
				stuckDays: cursor.stuckDays.toSorted(),
				lastAttemptAt: cursor.lastAttemptAt?.toISOString() ?? null,
				lastSuccessAt: cursor.lastSuccessAt?.toISOString() ?? null,
				failingSince: cursor.failingSince?.toISOString() ?? null,
				nextAttemptAt: cursor.nextAttemptAt.toISOString(),
				lastError: cursor.lastError,
			})),
			problems: problems.map((problem) => ({
				id: problem.id,
				source: problem.source,
				kind: problem.kind,
				externalKey: problem.externalKey,
				reason: problem.reason,
				raw: problem.raw,
				foundAt: problem.foundAt.toISOString(),
			})),
		};
	}
}
