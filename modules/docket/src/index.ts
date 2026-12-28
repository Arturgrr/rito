import type {
	AgendaApi,
	CasesApi,
	CourtsApi,
	DeadlinesApi,
	IdentityApi,
} from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { courtSubscriptions } from "./events/court-subscriptions.ts";
import { deadlineSubscriptions } from "./events/deadline-subscriptions.ts";
import { agendaRoutes } from "./http/routes/agenda.ts";
import { courtsRoutes } from "./http/routes/courts.ts";
import { deadlinesRoutes } from "./http/routes/deadlines.ts";
import { courtSyncJobs } from "./jobs/court-sync-jobs.ts";
import { recheckCasesJob } from "./jobs/recheck-cases-job.ts";
import { agendaTools } from "./mcp/agenda-tools.ts";
import { courtTools } from "./mcp/court-tools.ts";
import { deadlineTools } from "./mcp/deadline-tools.ts";
import { type Clock, systemClock } from "./providers/clock-provider.ts";
import { DatajudProvider } from "./providers/datajud-provider.ts";
import { DjenProvider } from "./providers/djen-provider.ts";
import { createAppointmentUseCases } from "./usecases/appointments/index.ts";
import { createClosureUseCases } from "./usecases/closures/index.ts";
import { createCourtUseCases } from "./usecases/court-sync/index.ts";
import {
	createDeadlinesApi,
	createDeadlineUseCases,
} from "./usecases/deadlines/index.ts";
import { createTaskUseCases } from "./usecases/tasks/index.ts";

export interface DocketDeps {
	identity: IdentityApi;
	cases: CasesApi;
}

const env = z.object({
	/** Chave pública que o CNJ divulga na wiki do DataJud. Sem ela, só o DJEN é consultado. */
	DATAJUD_API_KEY: z.string().trim().min(1).optional(),
});

/** Rede e relógio entram por aqui para o teste trocar os dois. */
export function defineDocketModule(external: {
	fetch: typeof fetch;
	clock: Clock;
}) {
	return {
		database: {
			name: "docket",
			agentInsertable: {
				deadlines:
					"status = 'proposed' and created_by_kind = 'agent' and notice_id is null and confirmed_by_user_id is null and closed_by_user_id is null and not date_settled",
				deadline_history: "action = 'proposed' and actor_kind = 'agent'",
				tasks:
					"status = 'open' and created_by_kind = 'agent' and completed_by_user_id is null",
				appointments:
					"status = 'proposed' and proposed_by_client_id is not null",
			},
			auditSubjects: {
				notice: "courts",
				sync_problem: "courts",
				deadline: "deadlines",
				task: "deadlines",
				court_closure: "deadlines",
				appointment: "agenda",
			},
		},
		env,
		create({ db, deps, env, jobs, logger }) {
			const { cases } = deps;
			const deadlines = createDeadlineUseCases({ db, cases, logger, jobs });
			const tasks = createTaskUseCases({ db, cases, logger });
			const closures = createClosureUseCases({ db });
			const deadlinesApi = createDeadlinesApi(deadlines);
			const apiKey = env.DATAJUD_API_KEY;
			const courts = createCourtUseCases({
				...deps,
				db,
				publicationDate: deadlines.getPublicationDate,
				djen: new DjenProvider(external),
				datajud: apiKey ? new DatajudProvider({ ...external, apiKey }) : null,
				jobs,
				clock: external.clock,
				logger,
			});
			const appointments = createAppointmentUseCases({ db, cases, logger });
			return {
				api: {
					courts: {
						listUnhandledNotices: (ctx, limit) =>
							courts.listUnhandledNotices.execute(ctx, limit),
						syncStatus: (ctx) => courts.listSourceStatuses.execute(ctx),
					},
					deadlines: deadlinesApi,
					agenda: {
						listBetween: (ctx, range) =>
							appointments.listAppointmentsBetween.execute(ctx, range),
					},
				},
				routes: {
					deadlines: deadlinesRoutes({ deadlines, tasks, closures }),
					courts: courtsRoutes(courts),
					agenda: agendaRoutes(appointments),
				},
				agentTools: [
					...deadlineTools({ deadlines, tasks }),
					...courtTools(courts),
					...agendaTools(appointments),
				],
				jobs: [
					recheckCasesJob(deadlines.syncDeadlineCases),
					...courtSyncJobs(courts),
				],
				subscriptions: [
					...deadlineSubscriptions(deadlines),
					...courtSubscriptions(courts),
				],
				health: () => courts.checkCourtSources.execute(),
			};
		},
	} satisfies ModuleDefinition<
		ModuleDb,
		typeof env,
		DocketDeps,
		{ courts: CourtsApi; deadlines: DeadlinesApi; agenda: AgendaApi }
	>;
}

/** A pauta: publicações dos tribunais, prazos, tarefas e compromissos. */
export const docketModule = defineDocketModule({
	fetch: globalThis.fetch,
	clock: systemClock,
});
