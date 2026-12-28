import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListNotificationPreferencesUseCase } from "../../../usecases/preferences/listNotificationPreferences-usecase.ts";
import {
	channels,
	preferenceCategory,
} from "../../schemas/notification-schemas.ts";

export function listNotificationPreferencesController(
	useCase: ListNotificationPreferencesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/preferences",
			{
				schema: {
					operationId: "listNotificationPreferences",
					summary: "Canais escolhidos para cada tipo de aviso",
					response: {
						200: z.array(
							channels.extend({
								category: preferenceCategory,
								inAppLocked: z.boolean(),
							}),
						),
						...errorResponses,
					},
				},
			},
			(request) => useCase.execute(ctxOf(request)),
		);
	};
}
