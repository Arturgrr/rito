import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	type Logger,
	type RequestContext,
	systemContext,
} from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import { NoticeRepository } from "../../repositories/notice-repository.ts";
import type { SealProceedingUseCase } from "./sealProceeding-usecase.ts";

/**
 * Publicações em segredo cujo processo ainda não foi fechado: vínculo feito depois, ou falha
 * anterior. Cada publicação conta uma vez, para não desfazer uma decisão posterior da pessoa.
 */
export class ReportPendingSecrecyUseCase {
	readonly #db: ModuleDb;
	readonly #cases: CasesApi;
	readonly #sealProceeding: SealProceedingUseCase;
	readonly #clock: Clock;
	readonly #logger: Logger;

	constructor(deps: {
		db: ModuleDb;
		cases: CasesApi;
		sealProceeding: SealProceedingUseCase;
		clock: Clock;
		logger: Logger;
	}) {
		this.#db = deps.db;
		this.#cases = deps.cases;
		this.#sealProceeding = deps.sealProceeding;
		this.#clock = deps.clock;
		this.#logger = deps.logger;
	}

	async execute(ctx: RequestContext): Promise<void> {
		const system = systemContext(ctx.tenantId, "courts.secrecy");
		const pending = await this.#db.run(system, ({ tx }) =>
			new NoticeRepository(tx).listUnreportedSecrets(),
		);
		for (const { proceedingId, caseId } of pending) {
			if (!proceedingId || !caseId) continue;
			try {
				const [owner] = await this.#cases.getByIds(system, [caseId]);
				const proceeding = owner?.proceedings.find(
					({ id }) => id === proceedingId,
				);
				// Mudou de caso: o vínculo novo chega pelo evento e ela volta para esta lista.
				if (!proceeding) continue;
				await this.#sealProceeding.execute(system, proceeding);
				await this.#db.run(system, ({ tx }) =>
					new NoticeRepository(tx).markSecretReported(
						proceedingId,
						this.#clock.now(),
					),
				);
			} catch (error) {
				this.#logger.error({ err: error }, "could not seal proceeding");
			}
		}
	}
}
