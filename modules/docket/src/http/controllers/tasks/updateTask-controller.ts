import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { UpdateTaskUseCase } from "../../../usecases/tasks/updateTask-usecase.ts";
import { taskEdit, taskView } from "../../schemas/task-schemas.ts";

export function updateTaskController(
	useCase: UpdateTaskUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.patch(
			"/tasks/:id",
			{
				schema: {
					operationId: "updateTask",
					summary: "Altera uma tarefa em aberto",
					params: idParams,
					body: taskEdit,
					response: { 200: taskView, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
