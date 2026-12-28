import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { UpdateDeadlineUseCase } from "../../../usecases/deadlines/updateDeadline-usecase.ts";
import { deadlineEdit, deadlineView } from "../../schemas/deadline-schemas.ts";

export function updateDeadlineController(
	useCase: UpdateDeadlineUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.patch(
			"/:id",
			{
				schema: {
					operationId: "updateDeadline",
					summary: "Altera um prazo proposto ou em aberto",
					params: idParams,
					body: deadlineEdit,
					response: { 200: deadlineView, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
