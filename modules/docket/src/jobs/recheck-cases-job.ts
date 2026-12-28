import type { JobDefinition } from "@rito/module-kit";
import {
	RECHECK_CASES,
	type SyncDeadlineCasesUseCase,
} from "../usecases/deadlines/syncDeadlineCases-usecase.ts";

/** Pega o que nenhum evento conta: caso que mudou de área e consulta que falhou. */
export const recheckCasesJob = (
	useCase: SyncDeadlineCasesUseCase,
): JobDefinition => ({
	name: RECHECK_CASES,
	cron: "*/15 * * * *",
	run: (ctx) => useCase.execute(ctx, { pending: true }),
});
