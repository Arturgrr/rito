import type { CasesApi, DeadlinesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { deadlineTools } from "./agent-tools.ts";
import { createClosureService } from "./core/closure-service.ts";
import { createDeadlineService } from "./core/deadline-service.ts";
import { noticeSubscriptions } from "./core/notice-handler.ts";
import { createTaskService } from "./core/task-service.ts";
import { deadlineRoutes } from "./http/routes.ts";

export interface DeadlinesDeps {
	cases: CasesApi;
}

export const deadlinesModule = {
	database: {
		name: "deadlines",
		agentInsertable: ["deadlines", "deadline_history", "tasks"],
	},
	env: z.object({}),
	create({ db, deps, logger }) {
		const shared = { db, cases: deps.cases, logger };
		const deadlines = createDeadlineService(shared);
		const tasks = createTaskService(shared);
		const closures = createClosureService(db);
		return {
			api: deadlines.api,
			routes: deadlineRoutes({ deadlines, tasks, closures }),
			subscriptions: noticeSubscriptions(shared),
			agentTools: deadlineTools({ deadlines, tasks }),
		};
	},
} satisfies ModuleDefinition<
	ModuleDb,
	z.ZodObject,
	DeadlinesDeps,
	DeadlinesApi
>;
