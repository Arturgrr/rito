import type { ModuleDb } from "@rito/db";
import { CreateCourtClosureUseCase } from "./createCourtClosure-usecase.ts";
import { DeleteCourtClosureUseCase } from "./deleteCourtClosure-usecase.ts";
import { ListCourtCalendarsUseCase } from "./listCourtCalendars-usecase.ts";
import { ListCourtClosuresUseCase } from "./listCourtClosures-usecase.ts";

export function createClosureUseCases(deps: { db: ModuleDb }) {
	return {
		createCourtClosure: new CreateCourtClosureUseCase(deps),
		deleteCourtClosure: new DeleteCourtClosureUseCase(deps),
		listCourtCalendars: new ListCourtCalendarsUseCase(),
		listCourtClosures: new ListCourtClosuresUseCase(deps),
	};
}

export type ClosureUseCases = ReturnType<typeof createClosureUseCases>;
