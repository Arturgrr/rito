import type { ModuleDb } from "@rito/db";
import {
	AppError,
	type CivilDate,
	type RequestContext,
} from "@rito/module-kit";
import { CourtClosureRepository } from "../../repositories/court-closure-repository.ts";
import type { StoredCalculation } from "../../repositories/deadline-repository.ts";
import {
	type CalculationInput,
	calculate,
	calculationInput,
} from "./deadline-calculation.ts";

export interface DateChoice {
	/** Data escolhida pela pessoa. Sem ela, vale a calculada. */
	dueOn?: CivilDate | undefined;
	calculation?: CalculationInput | undefined;
}

/** Faz a conta com os feriados do escritório. */
export async function calculateForOffice(
	db: ModuleDb,
	ctx: RequestContext,
	request: CalculationInput,
) {
	const input = calculationInput.parse(request);
	const closures = await db.run(ctx, ({ tx }) =>
		new CourtClosureRepository(tx).listForCalculation(input.courtCode),
	);
	return { input, result: calculate(input, closures) };
}

export async function resolveDate(
	db: ModuleDb,
	ctx: RequestContext,
	choice: DateChoice,
) {
	const calculation: StoredCalculation | null = choice.calculation
		? await calculateForOffice(db, ctx, choice.calculation)
		: null;
	const dueOn = choice.dueOn ?? calculation?.result.dueOn;
	if (!dueOn) {
		throw new AppError(
			"invalid_input",
			"Informe o vencimento ou os dados para calcular.",
		);
	}
	return { dueOn, calculation };
}
