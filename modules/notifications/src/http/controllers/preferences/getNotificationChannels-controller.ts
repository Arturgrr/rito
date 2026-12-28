import { errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GetNotificationChannelsUseCase } from "../../../usecases/preferences/getNotificationChannels-usecase.ts";

export function getNotificationChannelsController(
	useCase: GetNotificationChannelsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/channels",
			{
				schema: {
					operationId: "getNotificationChannels",
					summary: "Quais canais o servidor tem configurados",
					response: {
						200: z.object({ email: z.boolean(), push: z.boolean() }),
						...errorResponses,
					},
				},
			},
			() => useCase.execute(),
		);
	};
}
