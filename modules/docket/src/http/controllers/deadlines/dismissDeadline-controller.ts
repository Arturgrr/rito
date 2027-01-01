import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DismissDeadlineUseCase } from "../../../usecases/deadlines/dismissDeadline-usecase.ts";
import {
	deadlineView,
	reason,
	version,
} from "../../schemas/deadline-schemas.ts";

export function dismissDeadlineController(
	useCase: DismissDeadlineUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/dismiss",
			{
				schema: {
					operationId: "dismissDeadline",
					summary: "Dispensa um prazo que não precisa ser cumprido",
					params: idParams,
					body: z.object({ version, reason }),
					response: { 200: deadlineView, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
