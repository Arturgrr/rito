import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { CompleteTaskUseCase } from "../../../usecases/tasks/completeTask-usecase.ts";
import { version } from "../../schemas/deadline-schemas.ts";
import { taskView } from "../../schemas/task-schemas.ts";

export function completeTaskController(
	useCase: CompleteTaskUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/tasks/:id/complete",
			{
				schema: {
					operationId: "completeTask",
					summary: "Conclui uma tarefa",
					params: idParams,
					body: z.object({ version }),
					response: { 200: taskView, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(
					ctxOf(request),
					request.params.id,
					request.body.version,
				),
		);
	};
}
