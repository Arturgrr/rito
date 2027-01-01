import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { MovementRepository } from "../../repositories/movement-repository.ts";
import { ProceedingRepository } from "../../repositories/proceeding-repository.ts";
import { requireProceeding } from "../proceedings/proceeding-rules.ts";
import { toMovement } from "./movement-views.ts";

export class ListProceedingMovementsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		proceedingId: string,
		page: { page: number; pageSize: number },
	) {
		return this.#db.run(ctx, async ({ tx }) => {
			await requireProceeding(new ProceedingRepository(tx, ctx), proceedingId);
			const { rows, total } = await new MovementRepository(tx).listByProceeding(
				proceedingId,
				page,
			);
			return { items: rows.map((row) => toMovement(ctx, row)), total, ...page };
		});
	}
}
