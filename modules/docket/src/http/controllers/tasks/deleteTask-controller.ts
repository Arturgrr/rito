import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DeleteTaskUseCase } from "../../../usecases/tasks/deleteTask-usecase.ts";

export function deleteTaskController(
	useCase: DeleteTaskUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/tasks/:id",
			{
				schema: {
					operationId: "deleteTask",
					summary: "Apaga uma tarefa",
					params: idParams,
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);
	};
}
