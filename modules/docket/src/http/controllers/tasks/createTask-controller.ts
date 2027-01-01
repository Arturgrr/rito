import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CreateTaskUseCase } from "../../../usecases/tasks/createTask-usecase.ts";
import { newTask, taskView } from "../../schemas/task-schemas.ts";

export function createTaskController(
	useCase: CreateTaskUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/tasks",
			{
				schema: {
					operationId: "createTask",
					summary: "Cria uma tarefa",
					body: newTask,
					response: { 201: taskView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
