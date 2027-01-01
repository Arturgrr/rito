import type { ModuleDb } from "@rito/db";
import { FindProceedingByCnjUseCase } from "./findProceedingByCnj-usecase.ts";
import { ListMonitoredProceedingsUseCase } from "./listMonitoredProceedings-usecase.ts";
import { MarkProceedingSealedUseCase } from "./markProceedingSealed-usecase.ts";
import { MoveProceedingUseCase } from "./moveProceeding-usecase.ts";
import { RegisterProceedingUseCase } from "./registerProceeding-usecase.ts";
import { RemoveProceedingUseCase } from "./removeProceeding-usecase.ts";
import { UpdateProceedingUseCase } from "./updateProceeding-usecase.ts";

export function createProceedingUseCases(deps: { db: ModuleDb }) {
	return {
		findProceedingByCnj: new FindProceedingByCnjUseCase(deps),
		listMonitoredProceedings: new ListMonitoredProceedingsUseCase(deps),
		markProceedingSealed: new MarkProceedingSealedUseCase(deps),
		moveProceeding: new MoveProceedingUseCase(deps),
		registerProceeding: new RegisterProceedingUseCase(deps),
		removeProceeding: new RemoveProceedingUseCase(deps),
		updateProceeding: new UpdateProceedingUseCase(deps),
	};
}

export type ProceedingUseCases = ReturnType<typeof createProceedingUseCases>;
