import type { ModuleDb } from "@rito/db";
import {
	type Logger,
	type RequestContext,
	systemContext,
} from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import { DatajudSnapshotRepository } from "../../repositories/datajud-snapshot-repository.ts";
import {
	automaticSource,
	type SyncCursorRecord,
	SyncCursorRepository,
} from "../../repositories/sync-cursor-repository.ts";
import { SyncProblemRepository } from "../../repositories/sync-problem-repository.ts";
import type { ListSyncTargetsUseCase } from "./listSyncTargets-usecase.ts";
import { type Coverage, sourceStatus } from "./sync-status.ts";

const DATAJUD_OFF =
	"Consulta ao DataJud desligada neste servidor. As publicações vêm do DJEN e não dependem dele.";

/** Calculada na hora pelo relógio: mostra atraso mesmo se todas as rotinas pararam. */
export class LoadSyncOverviewUseCase {
	readonly #db: ModuleDb;
	readonly #listSyncTargets: ListSyncTargetsUseCase;
	readonly #datajudEnabled: boolean;
	readonly #clock: Clock;
	readonly #logger: Logger;

	constructor(deps: {
		db: ModuleDb;
		listSyncTargets: ListSyncTargetsUseCase;
		datajudEnabled: boolean;
		clock: Clock;
		logger: Logger;
	}) {
		this.#db = deps.db;
		this.#listSyncTargets = deps.listSyncTargets;
		this.#datajudEnabled = deps.datajudEnabled;
		this.#clock = deps.clock;
		this.#logger = deps.logger;
	}

	async execute({ tenantId }: Pick<RequestContext, "tenantId">) {
		const ctx = systemContext(tenantId, "courts.status");
		const expected = await this.#listSyncTargets.execute(ctx);
		if (expected.error) {
			this.#logger.error(
				{ err: expected.error },
				"could not list court targets",
			);
		}
		const stored = await this.#db.run(ctx, async ({ tx }) => ({
			cursors: await new SyncCursorRepository(tx).listActive(),
			problems: await new SyncProblemRepository(tx).listOpen(),
			snapshots: await new DatajudSnapshotRepository(tx).listAll(),
		}));
		const now = this.#clock.now();
		// Se não deu para listar, vale o que a rotina já conhecia.
		const has = (kind: SyncCursorRecord["targetKind"]) =>
			(expected.unknown.has(kind) ? stored.cursors : expected.targets).some(
				(target) => target.source === "djen" && target.targetKind === kind,
			);
		const coverage: Coverage = has("oab")
			? "oab"
			: has("proceeding")
				? "proceedings_only"
				: "none";
		const keys = new Set(
			stored.cursors.map((row) => `${row.source} ${row.targetKey}`),
		);
		const statusOf = (source: SyncCursorRecord["source"]) =>
			sourceStatus(
				{
					source,
					disabled:
						source === "datajud" && !this.#datajudEnabled ? DATAJUD_OFF : null,
					unlisted:
						expected.unknown.has("proceeding") ||
						(source === "djen" && expected.unknown.has("oab")),
					coverage,
					cursors: stored.cursors.filter((row) => row.source === source),
					missingTargets: expected.targets.filter(
						(target) =>
							target.source === source &&
							!keys.has(`${target.source} ${target.targetKey}`),
					).length,
					problems: stored.problems.filter((row) => row.source === source),
					snapshots: stored.snapshots,
				},
				now,
			);
		return {
			sources: automaticSource.map(statusOf),
			coverage,
			cursors: stored.cursors,
			problems: stored.problems,
			now,
		};
	}
}
