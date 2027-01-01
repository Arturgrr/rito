import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { ProceedingRepository } from "../../repositories/proceeding-repository.ts";
import { lockCase } from "../cases/case-rules.ts";
import { formatCnj } from "./cnj.ts";
import {
	cancelRelease,
	lockProceeding,
	type ProceedingDetails,
} from "./proceeding-rules.ts";
import { toProceedingDetail } from "./proceeding-views.ts";

export class UpdateProceedingUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		patch: ProceedingDetails & { monitored?: boolean },
	) {
		assertHuman(ctx, "proceeding.update");
		return this.#db.run(ctx, async ({ tx, audit }) => {
			const cases = new CaseRepository(tx, ctx);
			const proceedings = new ProceedingRepository(tx, ctx);
			const before = await lockProceeding(proceedings, id);
			const row = await proceedings.update(id, patch);
			if (!row) throw notFound("Processo");
			if (row.sealed && !before.sealed) {
				await cancelRelease(cases, await lockCase(cases, row.caseId));
			}
			const facts = [
				row.sealed !== before.sealed &&
					(row.sealed
						? "marcado como segredo de justiça"
						: "deixou de ser segredo de justiça"),
				row.monitored !== before.monitored &&
					(row.monitored ? "monitoramento ligado" : "monitoramento desligado"),
			].filter((fact) => fact !== false);
			await audit({
				action: "proceeding.updated",
				entityType: "proceeding",
				entityId: id,
				summary: `Processo ${formatCnj(row.cnjNumber)} alterado${facts.length > 0 ? `: ${facts.join(", ")}` : ""}.`,
			});
			return toProceedingDetail(row);
		});
	}
}
