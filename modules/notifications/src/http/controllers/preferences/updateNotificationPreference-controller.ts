import { ctxOf } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { UpdateNotificationPreferenceUseCase } from "../../../usecases/preferences/updateNotificationPreference-usecase.ts";
import {
	channels,
	noContent,
	preferenceCategory,
} from "../../schemas/notification-schemas.ts";

export function updateNotificationPreferenceController(
	useCase: UpdateNotificationPreferenceUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.put(
			"/preferences/:category",
			{
				schema: {
					operationId: "updateNotificationPreference",
					summary: "Escolhe os canais de um tipo de aviso",
					params: z.object({ category: preferenceCategory }),
					body: channels,
					response: noContent,
				},
			},
			async (request, reply) => {
				await useCase.execute(
					ctxOf(request),
					request.params.category,
					request.body,
				);
				return reply.status(204).send(null);
			},
		);
	};
}
