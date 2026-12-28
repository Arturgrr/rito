import {
	type CasesApi,
	type CourtsApi,
	type DeadlinesApi,
	type IdentityApi,
	oabRegistrationAdded,
	proceedingRegistered,
} from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	type ModuleDefinition,
	type RequestContext,
	subscribe,
} from "@rito/module-kit";
import { z } from "zod";
import { courtTools } from "./agent-tools.ts";
import type { Clock } from "./core/clock.ts";
import { createCourtSecrecy } from "./core/court-secrecy.ts";
import { createDatajudClient } from "./core/datajud-client.ts";
import { createDatajudSync } from "./core/datajud-sync.ts";
import { createDjenClient } from "./core/djen-client.ts";
import { createDjenSync } from "./core/djen-sync.ts";
import {
	createMonitor,
	datajudSnapshotReader,
	jobNames,
} from "./core/monitor.ts";
import { createNoticeService } from "./core/notice-service.ts";
import { createNoticeStore } from "./core/notice-store.ts";
import { createSyncCursors, LEASE_SECONDS } from "./core/sync-cursors.ts";
import { courtsRoutes } from "./http/routes.ts";

export interface CourtsDeps {
	identity: IdentityApi;
	cases: CasesApi;
	deadlines: DeadlinesApi;
}

const courtsEnv = z.object({
	/** Chave pública que o CNJ divulga na wiki do DataJud. Sem ela, só o DJEN é consultado. */
	DATAJUD_API_KEY: z.string().trim().min(1).optional(),
});

const schedulePayload = z.object({ force: z.boolean().default(false) });
const targetPayload = z.object({ cursorId: z.uuid(), force: z.boolean() });

/** Rede e relógio entram por aqui para o teste trocar os dois. */
export function defineCourtsModule(external: {
	fetch: typeof fetch;
	clock: Clock;
}) {
	return {
		database: { name: "courts" },
		env: courtsEnv,
		create({ db, deps, env, jobs, logger }) {
			const { clock } = external;
			const apiKey = env.DATAJUD_API_KEY;
			const base = { db, clock, logger, datajudEnabled: apiKey !== undefined };
			const secrecy = createCourtSecrecy({ ...base, cases: deps.cases });
			const store = createNoticeStore({ ...base, ...deps, secrecy });
			const cursors = createSyncCursors({ ...base, ...deps, store });
			const djen = createDjenClient(external);
			const djenSync = createDjenSync({
				...base,
				client: djen,
				store,
				cursors,
			});
			const datajud = apiKey
				? createDatajudClient({ ...external, apiKey })
				: null;
			const datajudSync = datajud
				? createDatajudSync({
						...base,
						client: datajud,
						cases: deps.cases,
						cursors,
						secrecy,
					})
				: null;
			const monitor = createMonitor({ ...base, cursors, secrecy, jobs });
			const notices = createNoticeService({
				...base,
				cases: deps.cases,
				store,
				secrecy,
			});
			const scheduleSoon = (ctx: RequestContext) =>
				jobs.enqueue(ctx, jobNames.schedule, {}, { singletonKey: "event" });

			return {
				api: {
					listUnhandledNotices: notices.listUnhandled,
					syncStatus: monitor.status,
				},
				routes: courtsRoutes({
					notices,
					monitor,
					datajud: datajudSnapshotReader(db),
				}),
				agentTools: courtTools({ notices, monitor, cases: deps.cases }),
				jobs: [
					{
						name: jobNames.schedule,
						cron: "*/15 * * * *",
						run: (ctx, payload) =>
							monitor.schedule(ctx, schedulePayload.parse(payload ?? {}).force),
					},
					{
						name: jobNames.djen,
						// O cursor já marca a próxima tentativa; repetir pela fila só gastaria o limite do DJEN.
						retryLimit: 0,
						concurrency: 2,
						timeoutSeconds: LEASE_SECONDS,
						run: async (ctx, payload) => {
							const { cursorId, force } = targetPayload.parse(payload);
							await djenSync.run(ctx, cursorId, force);
						},
					},
					{
						name: jobNames.datajud,
						retryLimit: 0,
						timeoutSeconds: LEASE_SECONDS,
						run: async (ctx, payload) => {
							const { cursorId, force } = targetPayload.parse(payload);
							// Sem chave não há o que consultar; o cursor sai de uso na próxima rotina.
							await datajudSync?.run(ctx, cursorId, force);
						},
					},
					{
						name: jobNames.watchdog,
						cron: "7,22,37,52 * * * *",
						run: (ctx) => monitor.watch(ctx),
					},
				],
				subscriptions: [
					subscribe(oabRegistrationAdded, "sync-new-oab", scheduleSoon),
					subscribe(
						proceedingRegistered,
						"link-and-sync-proceeding",
						async (ctx, event) => {
							// O evento pode chegar atrasado ou fora de ordem: vale o caso em que o processo está agora.
							const proceeding = await deps.cases.findProceedingByCnj(
								ctx,
								event.payload.cnjNumber,
							);
							await db.runOnce(
								ctx,
								event,
								"link-and-sync-proceeding",
								async (uow) => {
									if (proceeding) await store.linkByCnj(ctx, uow, proceeding);
								},
							);
							await secrecy.reportPending(ctx);
							await scheduleSoon(ctx);
						},
					),
				],
				health: async () => {
					if (!djen.available) {
						return { status: "degraded", detail: "O DJEN está fora do ar." };
					}
					if (!datajud) {
						return {
							status: "ok",
							detail: "DataJud desligado: falta DATAJUD_API_KEY.",
						};
					}
					return datajud.available
						? { status: "ok" }
						: { status: "degraded", detail: "O DataJud está fora do ar." };
				},
			};
		},
	} satisfies ModuleDefinition<
		ModuleDb,
		typeof courtsEnv,
		CourtsDeps,
		CourtsApi
	>;
}
