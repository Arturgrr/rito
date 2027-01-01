import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { calculateForOffice } from "./date-choice.ts";
import type { CalculationInput, Computation } from "./deadline-calculation.ts";

/** Calcula sem gravar. */
export class CalculateDeadlineUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		request: CalculationInput,
	): Promise<Computation> {
		return (await calculateForOffice(this.#db, ctx, request)).result;
	}
}
