import { ctxOf } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { RemovePushSubscriptionUseCase } from "../../../usecases/push/removePushSubscription-usecase.ts";
import { noContent } from "../../schemas/notification-schemas.ts";

export function removePushSubscriptionController(
	useCase: RemovePushSubscriptionUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/push/subscriptions",
			{
				schema: {
					operationId: "removePushSubscription",
					summary: "Desativa o push neste navegador",
					querystring: z.object({ endpoint: z.url().max(2000) }),
					response: noContent,
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.query.endpoint);
				return reply.status(204).send(null);
			},
		);
	};
}
