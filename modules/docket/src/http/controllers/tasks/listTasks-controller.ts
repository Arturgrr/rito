import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListTasksUseCase } from "../../../usecases/tasks/listTasks-usecase.ts";
import { flag } from "../../schemas/deadline-schemas.ts";
import { taskView } from "../../schemas/task-schemas.ts";

export function listTasksController(
	useCase: ListTasksUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/tasks",
			{
				schema: {
					operationId: "listTasks",
					summary: "Tarefas do escritório",
					querystring: pageQuery.extend({
						status: z.enum(["open", "done"]).optional(),
						caseId: z.uuid().optional(),
						deadlineId: z.uuid().optional(),
						to: z.iso.date().optional(),
						overdue: flag,
					}),
					response: { 200: pageOf(taskView), ...errorResponses },
				},
			},
			(request) => {
				const { page, pageSize, ...filter } = request.query;
				return useCase.execute(ctxOf(request), filter, { page, pageSize });
			},
		);
	};
}
