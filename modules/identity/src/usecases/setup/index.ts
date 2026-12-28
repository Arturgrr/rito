import type { ModuleDb } from "@rito/db";
import { GetSetupStatusUseCase } from "./getSetupStatus-usecase.ts";
import { RunSetupUseCase } from "./runSetup-usecase.ts";

export function createSetupUseCases(deps: {
	db: ModuleDb;
	setupToken: string | undefined;
	hashPassword: (password: string) => Promise<string>;
}) {
	return {
		getSetupStatus: new GetSetupStatusUseCase(deps),
		runSetup: new RunSetupUseCase(deps),
	};
}

export type SetupUseCases = ReturnType<typeof createSetupUseCases>;
