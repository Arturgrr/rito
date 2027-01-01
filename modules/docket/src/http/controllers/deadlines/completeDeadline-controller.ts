import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { CompleteDeadlineUseCase } from "../../../usecases/deadlines/completeDeadline-usecase.ts";
import {
	deadlineView,
	reason,
	version,
} from "../../schemas/deadline-schemas.ts";

export function completeDeadlineController(
	useCase: CompleteDeadlineUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/complete",
			{
				schema: {
					operationId: "completeDeadline",
					summary: "Marca um prazo como cumprido",
					params: idParams,
					body: z.object({ version, note: reason.optional() }),
					response: { 200: deadlineView, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
