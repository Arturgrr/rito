import type { CasesApi, DeadlinesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleCreateInput, ModuleInstance } from "@rito/module-kit";
import { deadlineTools } from "./agent-tools.ts";
import {
	createCaseSync,
	pendingDeadlines,
	RECHECK_CASES,
} from "./core/case-sync.ts";
import { createClosureService } from "./core/closure-service.ts";
import { createDeadlineService } from "./core/deadline-service.ts";
import { noticeSubscriptions } from "./core/notice-handler.ts";
import { createTaskService } from "./core/task-service.ts";
import { deadlineRoutes } from "./http/routes.ts";

export interface DeadlinesDeps {
	cases: CasesApi;
}

export function createDeadlines({
	db,
	deps,
	logger,
	jobs,
}: Omit<ModuleCreateInput<ModuleDb, unknown, DeadlinesDeps>, "env">) {
	const syncCases = createCaseSync({ db, cases: deps.cases });
	const shared = { db, cases: deps.cases, logger, syncCases, jobs };
	const deadlines = createDeadlineService(shared);
	const tasks = createTaskService(shared);
	const closures = createClosureService(db);
	return {
		api: deadlines.api,
		routes: { deadlines: deadlineRoutes({ deadlines, tasks, closures }) },
		subscriptions: noticeSubscriptions(shared),
		jobs: [
			{
				// Pega o que nenhum evento conta: caso que mudou de área e consulta que falhou.
				name: RECHECK_CASES,
				cron: "*/15 * * * *",
				run: (ctx) => syncCases(ctx, pendingDeadlines),
			},
		],
		agentTools: deadlineTools({ deadlines, tasks }),
	} satisfies ModuleInstance<DeadlinesApi>;
}
