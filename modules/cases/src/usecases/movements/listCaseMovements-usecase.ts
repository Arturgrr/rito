import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { MovementRepository } from "../../repositories/movement-repository.ts";
import { requireCase } from "../cases/case-rules.ts";
import { toMovement } from "./movement-views.ts";

export class ListCaseMovementsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, caseId: string, limit: number) {
		return this.#db.run(ctx, async ({ tx }) => {
			await requireCase(new CaseRepository(tx, ctx), caseId);
			const rows = await new MovementRepository(tx).listByCase(caseId, limit);
			return rows.map((row) => ({
				...toMovement(ctx, row.movement),
				cnjNumber: row.cnjNumber,
			}));
		});
	}
}
