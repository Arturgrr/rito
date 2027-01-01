import type { ModuleDb } from "@rito/db";
import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import { type MovementBatch, storeMovements } from "./store-movements.ts";

/** Andamentos que uma rotina trouxe do tribunal. */
export class AppendMovementsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		input: MovementBatch,
	): Promise<{ added: number }> {
		assertNotAgent(ctx, "movement.append");
		return this.#db.run(ctx, (uow) => storeMovements(ctx, uow, input));
	}
}
