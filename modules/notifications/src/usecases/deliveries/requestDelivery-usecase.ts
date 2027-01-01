import type { JobQueue, Logger, RequestContext } from "@rito/module-kit";

export const DELIVER_JOB = "deliver-notifications";
/** Junta num e-mail só as publicações que chegam na mesma consulta ao DJEN. */
const GROUPING_SECONDS = 60;

/** Pede o envio. Se falhar, a rotina periódica envia do mesmo jeito. */
export class RequestDeliveryUseCase {
	readonly #jobs: JobQueue;
	readonly #logger: Logger;

	constructor(deps: { jobs: JobQueue; logger: Logger }) {
		this.#jobs = deps.jobs;
		this.#logger = deps.logger;
	}

	async execute(ctx: RequestContext): Promise<void> {
		try {
			await this.#jobs.enqueue(
				ctx,
				DELIVER_JOB,
				{},
				{ singletonKey: "soon", startAfterSeconds: GROUPING_SECONDS },
			);
		} catch (error) {
			// O aviso já está gravado e a rotina de 5 em 5 minutos o envia.
			this.#logger.warn({ err: error }, "could not enqueue delivery");
		}
	}
}
