import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListCourtClosuresUseCase } from "../../../usecases/closures/listCourtClosures-usecase.ts";
import { closureView, newClosure } from "../../schemas/closure-schemas.ts";

export function listCourtClosuresController(
	useCase: ListCourtClosuresUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/closures",
			{
				schema: {
					operationId: "listCourtClosures",
					summary: "Feriados e suspensões cadastrados pelo escritório",
					querystring: z.object({
						courtCode: newClosure.shape.courtCode.optional(),
					}),
					response: { 200: z.array(closureView), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query),
		);
	};
}
