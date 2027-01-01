import type { JobQueue, RequestContext } from "@rito/module-kit";
import { syncJobs } from "./sync-jobs.ts";

/** Algo mudou no que há para consultar: não espera o próximo horário da rotina. */
export class ScheduleSyncSoonUseCase {
	readonly #jobs: JobQueue;

	constructor(deps: { jobs: JobQueue }) {
		this.#jobs = deps.jobs;
	}

	execute(ctx: RequestContext): Promise<void> {
		return this.#jobs.enqueue(
			ctx,
			syncJobs.schedule,
			{},
			{ singletonKey: "event" },
		);
	}
}
