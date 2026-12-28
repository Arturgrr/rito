import type { JobDefinition } from "@rito/module-kit";
import { z } from "zod";
import type { CourtUseCases } from "../usecases/court-sync/index.ts";
import { LEASE_SECONDS, syncJobs } from "../usecases/court-sync/sync-jobs.ts";

const schedulePayload = z.object({ force: z.boolean().default(false) });
const targetPayload = z.object({ cursorId: z.uuid(), force: z.boolean() });

export const courtSyncJobs = (useCases: CourtUseCases): JobDefinition[] => [
	{
		name: syncJobs.schedule,
		cron: "*/15 * * * *",
		run: (ctx, payload) =>
			useCases.scheduleCourtSync.execute(
				ctx,
				schedulePayload.parse(payload ?? {}).force,
			),
	},
	{
		name: syncJobs.djen,
		// O cursor já marca a próxima tentativa; repetir pela fila só gastaria o limite do DJEN.
		retryLimit: 0,
		concurrency: 2,
		timeoutSeconds: LEASE_SECONDS,
		run: async (ctx, payload) =>
			useCases.syncDjenTarget.execute(ctx, targetPayload.parse(payload)),
	},
	{
		name: syncJobs.datajud,
		retryLimit: 0,
		timeoutSeconds: LEASE_SECONDS,
		run: async (ctx, payload) =>
			useCases.syncDatajudTarget.execute(ctx, targetPayload.parse(payload)),
	},
	{
		name: syncJobs.watchdog,
		cron: "7,22,37,52 * * * *",
		run: (ctx) => useCases.watchCourtSync.execute(ctx),
	},
];
