import { civilDate, ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { HandleOlderNoticesUseCase } from "../../../usecases/notices/handleOlderNotices-usecase.ts";
import { noticeDismiss } from "../../schemas/notice-schemas.ts";

export function handleOlderNoticesController(
	useCase: HandleOlderNoticesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/notices/handle-older",
			{
				schema: {
					operationId: "handleOlderNotices",
					summary: "Marca como tratadas todas as publicações até uma data",
					body: z.object({
						availableThrough: civilDate,
						/** O da conferência. Se algo mudou desde então, nada é marcado (409). */
						fingerprint: z.string().min(1).max(100),
						dismiss: noticeDismiss,
					}),
					response: {
						200: z.object({ handled: z.number().int() }),
						...errorResponses,
					},
				},
			},
			(request) => useCase.execute(ctxOf(request), request.body),
		);
	};
}
