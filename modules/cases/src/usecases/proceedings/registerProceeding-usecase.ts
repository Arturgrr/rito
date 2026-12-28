import { proceedingRegistered } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { ProceedingRepository } from "../../repositories/proceeding-repository.ts";
import { caseLabel, lockCase } from "../cases/case-rules.ts";
import { formatCnj, parseCnjNumber } from "./cnj.ts";
import {
	assertAcceptsProceeding,
	type ProceedingDetails,
	receiveProceeding,
} from "./proceeding-rules.ts";
import { toProceedingDetail } from "./proceeding-views.ts";

export class RegisterProceedingUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		caseId: string,
		data: ProceedingDetails & { cnjNumber: string },
	) {
		assertHuman(ctx, "proceeding.register");
		const { number, courtCode } = parseCnjNumber(data.cnjNumber);
		return this.#db.run(ctx, async ({ tx, publish, audit }) => {
			const cases = new CaseRepository(tx, ctx);
			const proceedings = new ProceedingRepository(tx, ctx);
			const parent = await lockCase(cases, caseId);
			assertAcceptsProceeding(parent);
			const row = await proceedings.create({
				...data,
				cnjNumber: number,
				courtCode,
				caseId,
				tenantId: ctx.tenantId,
			});
			if (!row) {
				const existing = await proceedings.findByCnj(number);
				throw new AppError(
					"conflict",
					existing?.caseId === caseId
						? "Este processo já está neste caso."
						: "Este processo já está cadastrado em outro caso.",
					existing && { caseId: existing.caseId },
				);
			}
			await receiveProceeding(cases, parent, row);
			await publish(proceedingRegistered, {
				proceedingId: row.id,
				caseId,
				cnjNumber: number,
				courtCode,
			});
			await audit({
				action: "proceeding.registered",
				entityType: "proceeding",
				entityId: row.id,
				summary: `Processo ${formatCnj(number)} (${courtCode}) cadastrado no caso ${caseLabel(parent.title)}, com monitoramento ligado.`,
			});
			return toProceedingDetail(row);
		});
	}
}
