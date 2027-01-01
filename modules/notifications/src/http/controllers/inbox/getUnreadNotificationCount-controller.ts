import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GetUnreadNotificationCountUseCase } from "../../../usecases/inbox/getUnreadNotificationCount-usecase.ts";

export function getUnreadNotificationCountController(
	useCase: GetUnreadNotificationCountUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/unread-count",
			{
				schema: {
					operationId: "getUnreadNotificationCount",
					summary: "Quantidade de avisos não lidos",
					response: {
						200: z.object({ unread: z.number().int() }),
						...errorResponses,
					},
				},
			},
			(request) => useCase.execute(ctxOf(request)),
		);
	};
}
