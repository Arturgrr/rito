import type {
	AgendaApi,
	CasesApi,
	CourtsApi,
	DeadlinesApi,
	IdentityApi,
} from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { createAgenda } from "./agenda/index.ts";
import { type Clock, systemClock } from "./courts/core/clock.ts";
import { courtsEnv, createCourts } from "./courts/module.ts";
import { createDeadlines } from "./deadlines/index.ts";

export interface DocketDeps {
	identity: IdentityApi;
	cases: CasesApi;
}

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
		env: courtsEnv,
		create({ db, deps, env, jobs, logger }) {
			const { cases } = deps;
			const deadlines = createDeadlines({ db, deps: { cases }, logger, jobs });
			const courts = createCourts(external)({
				db,
				deps: { ...deps, deadlines: deadlines.api },
				env,
				jobs,
				logger,
			});
			const agenda = createAgenda({ db, cases, logger });
			return {
				api: {
					courts: courts.api,
					deadlines: deadlines.api,
					agenda: agenda.api,
				},
				routes: { ...deadlines.routes, ...courts.routes, ...agenda.routes },
				agentTools: [
					...deadlines.agentTools,
					...courts.agentTools,
					...agenda.agentTools,
				],
				jobs: [...deadlines.jobs, ...courts.jobs],
				subscriptions: [...deadlines.subscriptions, ...courts.subscriptions],
				health: courts.health,
			};
		},
	} satisfies ModuleDefinition<
		ModuleDb,
		typeof courtsEnv,
		DocketDeps,
		{ courts: CourtsApi; deadlines: DeadlinesApi; agenda: AgendaApi }
	>;
}

/** A pauta: publicações dos tribunais, prazos, tarefas e compromissos. */
export const docketModule = defineDocketModule({
	fetch: globalThis.fetch,
	clock: systemClock,
});
