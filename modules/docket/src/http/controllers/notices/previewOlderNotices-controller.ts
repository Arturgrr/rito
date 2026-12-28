import { civilDate, ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { PreviewOlderNoticesUseCase } from "../../../usecases/notices/previewOlderNotices-usecase.ts";

export function previewOlderNoticesController(
	useCase: PreviewOlderNoticesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/notices/handle-older",
			{
				schema: {
					operationId: "previewOlderNotices",
					summary:
						"Conta as publicações antigas não tratadas, antes de marcar todas",
					querystring: z.object({ availableThrough: civilDate }),
					response: {
						200: z.object({
							count: z.number().int(),
							firstAvailableOn: civilDate.nullable(),
							lastAvailableOn: civilDate.nullable(),
							/** Identifica as publicações contadas. Envie de volta ao marcar. */
							fingerprint: z.string(),
						}),
						...errorResponses,
					},
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.query.availableThrough),
		);
	};
}
