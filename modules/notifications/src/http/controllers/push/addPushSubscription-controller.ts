import { ctxOf } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AddPushSubscriptionUseCase } from "../../../usecases/push/addPushSubscription-usecase.ts";
import { noContent } from "../../schemas/notification-schemas.ts";

/** Chaves geradas pelo navegador: ponto P-256 (65 bytes) e segredo (16 bytes), em base64url. */
const pushTarget = z.object({
	endpoint: z.url().max(2000),
	p256dh: z.string().regex(/^B[A-Za-z0-9_-]{86}$/),
	auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
});

export function addPushSubscriptionController(
	useCase: AddPushSubscriptionUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/push/subscriptions",
			{
				schema: {
					operationId: "addPushSubscription",
					summary: "Ativa o push neste navegador",
					body: pushTarget,
					response: noContent,
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.body);
				return reply.status(204).send(null);
			},
		);
	};
}
