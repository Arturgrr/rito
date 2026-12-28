import type { ModuleDb } from "@rito/db";
import { AddManualMovementUseCase } from "./addManualMovement-usecase.ts";
import { AppendMovementsUseCase } from "./appendMovements-usecase.ts";
import { ListCaseMovementsUseCase } from "./listCaseMovements-usecase.ts";
import { ListProceedingMovementsUseCase } from "./listProceedingMovements-usecase.ts";

export function createMovementUseCases(deps: { db: ModuleDb }) {
	return {
		addManualMovement: new AddManualMovementUseCase(deps),
		appendMovements: new AppendMovementsUseCase(deps),
		listCaseMovements: new ListCaseMovementsUseCase(deps),
		listProceedingMovements: new ListProceedingMovementsUseCase(deps),
	};
}

export type MovementUseCases = ReturnType<typeof createMovementUseCases>;
