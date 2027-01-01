import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { MovementRepository } from "../../repositories/movement-repository.ts";
import { ProceedingRepository } from "../../repositories/proceeding-repository.ts";
import { caseLabel, lockCase } from "../cases/case-rules.ts";
import { formatCnj } from "./cnj.ts";
import { keepHiddenWithout, lockProceeding } from "./proceeding-rules.ts";

/** Só para cadastro errado: com andamento gravado, o histórico não pode sumir. */
export class RemoveProceedingUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string): Promise<void> {
		assertHuman(ctx, "proceeding.delete");
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const cases = new CaseRepository(tx, ctx);
			const proceedings = new ProceedingRepository(tx, ctx);
			const row = await lockProceeding(proceedings, id, "update");
			if ((await new MovementRepository(tx).countByProceeding(id)) > 0) {
				throw new AppError(
					"conflict",
					"Este processo já tem andamentos e não pode ser removido. Desligue o monitoramento ou mova para o caso certo.",
				);
			}
			await proceedings.remove(id);
			const parent = await lockCase(cases, row.caseId);
			await keepHiddenWithout(cases, parent, row);
			await audit({
				action: "proceeding.deleted",
				entityType: "proceeding",
				entityId: id,
				summary: `Processo ${formatCnj(row.cnjNumber)} removido do caso ${caseLabel(parent.title)}: cadastro errado, sem andamentos.`,
			});
		});
	}
}
