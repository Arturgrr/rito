import type { JobDefinition } from "@rito/module-kit";
import type { PurgeDeletedFilesUseCase } from "../usecases/files/purgeDeletedFiles-usecase.ts";

export const purgeDeletedFilesJob = (
	useCase: PurgeDeletedFilesUseCase,
): JobDefinition => ({
	name: "purge-deleted-files",
	cron: "15 3 * * *",
	run: (ctx) => useCase.execute(ctx),
});
