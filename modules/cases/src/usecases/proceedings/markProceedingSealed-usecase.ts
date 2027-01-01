import type { ModuleDb } from "@rito/db";
import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { ProceedingRepository } from "../../repositories/proceeding-repository.ts";
import { lockCase } from "../cases/case-rules.ts";
import { formatCnj } from "./cnj.ts";
import { cancelRelease, lockProceeding } from "./proceeding-rules.ts";

/** Já em segredo, não faz nada: a consulta diária não pode desfazer a liberação dada por uma pessoa. */
export class MarkProceedingSealedUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, proceedingId: string): Promise<void> {
		assertNotAgent(ctx, "proceeding.seal");
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const cases = new CaseRepository(tx, ctx);
			const proceedings = new ProceedingRepository(tx, ctx);
			const current = await lockProceeding(proceedings, proceedingId);
			if (current.sealed) return;
			await proceedings.update(proceedingId, { sealed: true });
			await cancelRelease(cases, await lockCase(cases, current.caseId));
			await audit({
				action: "proceeding.sealed",
				entityType: "proceeding",
				entityId: proceedingId,
				summary: `Processo ${formatCnj(current.cnjNumber)} marcado como segredo de justiça por indicação do tribunal.`,
			});
		});
	}
}
