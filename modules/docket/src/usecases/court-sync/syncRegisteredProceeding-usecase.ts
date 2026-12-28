import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { linkProceedingNotices } from "../notices/link-proceeding-notices.ts";
import type { ReportPendingSecrecyUseCase } from "../notices/reportPendingSecrecy-usecase.ts";
import type { ScheduleSyncSoonUseCase } from "./scheduleSyncSoon-usecase.ts";

/** Processo cadastrado, ou que mudou de caso: recebe as publicações que já tinham chegado e entra na fila. */
export class SyncRegisteredProceedingUseCase {
	readonly #db: ModuleDb;
	readonly #cases: CasesApi;
	readonly #reportPendingSecrecy: ReportPendingSecrecyUseCase;
	readonly #scheduleSyncSoon: ScheduleSyncSoonUseCase;

	constructor(deps: {
		db: ModuleDb;
		cases: CasesApi;
		reportPendingSecrecy: ReportPendingSecrecyUseCase;
		scheduleSyncSoon: ScheduleSyncSoonUseCase;
	}) {
		this.#db = deps.db;
		this.#cases = deps.cases;
		this.#reportPendingSecrecy = deps.reportPendingSecrecy;
		this.#scheduleSyncSoon = deps.scheduleSyncSoon;
	}

	/** `handler` marca o evento como já tratado. */
	async execute(
		ctx: RequestContext,
		event: { id: string; payload: { cnjNumber: string } },
		handler: string,
	): Promise<void> {
		// O evento pode chegar atrasado ou fora de ordem: vale o caso em que o processo está agora.
		const proceeding = await this.#cases.findProceedingByCnj(
			ctx,
			event.payload.cnjNumber,
		);
		await this.#db.runOnce(ctx, event, handler, async (uow) => {
			if (proceeding) await linkProceedingNotices(ctx, uow, proceeding);
		});
		await this.#reportPendingSecrecy.execute(ctx);
		await this.#scheduleSyncSoon.execute(ctx);
	}
}
