import type { CasesApi, IdentityApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { JobQueue, Logger } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import type { DatajudProvider } from "../../providers/datajud-provider.ts";
import type { DjenProvider } from "../../providers/djen-provider.ts";
import { createNoticeUseCases } from "../notices/index.ts";
import type { PublicationDate } from "../notices/prepareNotices-usecase.ts";
import { CheckCourtSourcesUseCase } from "./checkCourtSources-usecase.ts";
import { DescribeSyncForAgentUseCase } from "./describeSyncForAgent-usecase.ts";
import { GetCourtSyncStatusUseCase } from "./getCourtSyncStatus-usecase.ts";
import { GetDatajudSnapshotUseCase } from "./getDatajudSnapshot-usecase.ts";
import { ListSourceStatusesUseCase } from "./listSourceStatuses-usecase.ts";
import { ListSyncTargetsUseCase } from "./listSyncTargets-usecase.ts";
import { LoadSyncOverviewUseCase } from "./loadSyncOverview-usecase.ts";
import { ReconcileSyncTargetsUseCase } from "./reconcileSyncTargets-usecase.ts";
import { ResolveCourtSyncProblemUseCase } from "./resolveCourtSyncProblem-usecase.ts";
import { RunSyncTargetUseCase } from "./runSyncTarget-usecase.ts";
import { SaveDjenReadingUseCase } from "./saveDjenReading-usecase.ts";
import { ScheduleCourtSyncUseCase } from "./scheduleCourtSync-usecase.ts";
import { ScheduleSyncSoonUseCase } from "./scheduleSyncSoon-usecase.ts";
import { SyncCourtsNowUseCase } from "./syncCourtsNow-usecase.ts";
import { SyncDatajudTargetUseCase } from "./syncDatajudTarget-usecase.ts";
import { SyncDjenTargetUseCase } from "./syncDjenTarget-usecase.ts";
import { SyncRegisteredProceedingUseCase } from "./syncRegisteredProceeding-usecase.ts";
import { WatchCourtSyncUseCase } from "./watchCourtSync-usecase.ts";

export interface CourtDeps {
	db: ModuleDb;
	identity: IdentityApi;
	cases: CasesApi;
	publicationDate: PublicationDate;
	djen: DjenProvider;
	/** Nulo sem a chave: só o DJEN é consultado. */
	datajud: DatajudProvider | null;
	jobs: JobQueue;
	clock: Clock;
	logger: Logger;
}

/**
 * Publicações e consultas aos tribunais, montadas juntas: a consulta grava publicação, e a lista de publicações
 * diz se a consulta está em dia.
 */
export function createCourtUseCases(input: CourtDeps) {
	const deps = { ...input, datajudEnabled: input.datajud !== null };
	const listSyncTargets = new ListSyncTargetsUseCase(deps);
	const loadSyncOverview = new LoadSyncOverviewUseCase({
		...deps,
		listSyncTargets,
	});
	const listSourceStatuses = new ListSourceStatusesUseCase({
		loadSyncOverview,
	});

	const notices = createNoticeUseCases({ ...deps, listSourceStatuses });
	const { prepareNotices, reportPendingSecrecy, sealProceeding } = notices;

	const reconcileSyncTargets = new ReconcileSyncTargetsUseCase({
		...deps,
		listSyncTargets,
	});
	const runSyncTarget = new RunSyncTargetUseCase(deps);
	const scheduleSyncSoon = new ScheduleSyncSoonUseCase(deps);
	return {
		...notices,
		checkCourtSources: new CheckCourtSourcesUseCase(deps),
		describeSyncForAgent: new DescribeSyncForAgentUseCase({ loadSyncOverview }),
		getCourtSyncStatus: new GetCourtSyncStatusUseCase({ loadSyncOverview }),
		getDatajudSnapshot: new GetDatajudSnapshotUseCase(deps),
		listSourceStatuses,
		resolveCourtSyncProblem: new ResolveCourtSyncProblemUseCase(deps),
		scheduleCourtSync: new ScheduleCourtSyncUseCase({
			...deps,
			reconcileSyncTargets,
			reportPendingSecrecy,
		}),
		scheduleSyncSoon,
		syncCourtsNow: new SyncCourtsNowUseCase(deps),
		syncDatajudTarget: new SyncDatajudTargetUseCase({
			...deps,
			runSyncTarget,
			sealProceeding,
		}),
		syncDjenTarget: new SyncDjenTargetUseCase({
			...deps,
			runSyncTarget,
			saveDjenReading: new SaveDjenReadingUseCase({ ...deps, prepareNotices }),
		}),
		syncRegisteredProceeding: new SyncRegisteredProceedingUseCase({
			...deps,
			reportPendingSecrecy,
			scheduleSyncSoon,
		}),
		watchCourtSync: new WatchCourtSyncUseCase({
			...deps,
			reconcileSyncTargets,
			loadSyncOverview,
		}),
	};
}

export type CourtUseCases = ReturnType<typeof createCourtUseCases>;
