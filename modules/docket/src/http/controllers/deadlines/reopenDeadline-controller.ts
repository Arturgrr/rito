import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ReopenDeadlineUseCase } from "../../../usecases/deadlines/reopenDeadline-usecase.ts";
import {
	deadlineView,
	reason,
	version,
} from "../../schemas/deadline-schemas.ts";

export function reopenDeadlineController(
	useCase: ReopenDeadlineUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/reopen",
			{
				schema: {
					operationId: "reopenDeadline",
					summary: "Reabre um prazo cumprido ou dispensado",
					params: idParams,
					body: z.object({ version, reason: reason.optional() }),
					response: { 200: deadlineView, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
