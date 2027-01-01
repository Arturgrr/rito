import {
	assertHuman,
	type JobQueue,
	type RequestContext,
} from "@rito/module-kit";
import { syncJobs } from "./sync-jobs.ts";

/** Pedido de uma pessoa. Só põe na fila. */
export class SyncCourtsNowUseCase {
	readonly #jobs: JobQueue;

	constructor(deps: { jobs: JobQueue }) {
		this.#jobs = deps.jobs;
	}

	async execute(ctx: RequestContext): Promise<void> {
		assertHuman(ctx, "sync.request");
		await this.#jobs.enqueue(
			ctx,
			syncJobs.schedule,
			{ force: true },
			{ singletonKey: "manual" },
		);
	}
}
