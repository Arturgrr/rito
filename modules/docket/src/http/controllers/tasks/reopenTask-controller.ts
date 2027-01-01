import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ReopenTaskUseCase } from "../../../usecases/tasks/reopenTask-usecase.ts";
import { version } from "../../schemas/deadline-schemas.ts";
import { taskView } from "../../schemas/task-schemas.ts";

export function reopenTaskController(
	useCase: ReopenTaskUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/tasks/:id/reopen",
			{
				schema: {
					operationId: "reopenTask",
					summary: "Reabre uma tarefa concluída",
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
