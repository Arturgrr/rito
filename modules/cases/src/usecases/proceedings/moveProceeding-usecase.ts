import { proceedingRegistered } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import {
	type CaseRecord,
	CaseRepository,
} from "../../repositories/case-repository.ts";
import { ProceedingRepository } from "../../repositories/proceeding-repository.ts";
import { caseLabel, lockCase } from "../cases/case-rules.ts";
import { formatCnj } from "./cnj.ts";
import {
	assertAcceptsProceeding,
	keepHiddenWithout,
	lockProceeding,
	receiveProceeding,
} from "./proceeding-rules.ts";
import { toProceedingDetail } from "./proceeding-views.ts";

/** Conserta processo cadastrado no caso errado. Os andamentos vão junto; as anotações ficam. */
export class MoveProceedingUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string, caseId: string) {
		assertHuman(ctx, "proceeding.move");
		return this.#db.run(ctx, async ({ tx, publish, audit }) => {
			const cases = new CaseRepository(tx, ctx);
			const proceedings = new ProceedingRepository(tx, ctx);
			const before = await lockProceeding(proceedings, id);
			if (before.caseId === caseId) {
				throw new AppError("conflict", "Este processo já está neste caso.");
			}
			// Sempre na mesma ordem, para duas mudanças cruzadas não travarem uma à outra.
			const locked = new Map<string, CaseRecord>();
			for (const each of [before.caseId, caseId].sort()) {
				locked.set(each, await lockCase(cases, each));
			}
			const from = locked.get(before.caseId);
			const to = locked.get(caseId);
			if (!from || !to) throw notFound("Caso");
			assertAcceptsProceeding(to);
			const row = await proceedings.update(id, { caseId });
			if (!row) throw notFound("Processo");
			await receiveProceeding(cases, to, row);
			await keepHiddenWithout(cases, from, row);
			await publish(proceedingRegistered, {
				proceedingId: id,
				caseId,
				cnjNumber: row.cnjNumber,
				courtCode: row.courtCode,
			});
			await audit({
				action: "proceeding.moved",
				entityType: "proceeding",
				entityId: id,
				summary: `Processo ${formatCnj(row.cnjNumber)} movido do caso ${caseLabel(from.title)} para o caso ${caseLabel(to.title)}.`,
			});
			return toProceedingDetail(row);
		});
	}
}
