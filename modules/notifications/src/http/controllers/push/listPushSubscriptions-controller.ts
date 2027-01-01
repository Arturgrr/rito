import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListPushSubscriptionsUseCase } from "../../../usecases/push/listPushSubscriptions-usecase.ts";

const pushDevice = z.object({
	id: z.uuid(),
	endpointHash: z
		.string()
		.describe(
			"SHA-256 do `endpoint` da inscrição, em hexadecimal, para a tela achar este aparelho.",
		),
	service: z.string().nullable(),
	createdAt: z.string(),
});

export function listPushSubscriptionsController(
	useCase: ListPushSubscriptionsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/push/subscriptions",
			{
				schema: {
					operationId: "listPushSubscriptions",
					summary: "Aparelhos da pessoa conectada que recebem push",
					response: { 200: z.array(pushDevice), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request)),
		);
	};
}
