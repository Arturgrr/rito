import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListNotificationDeliveriesUseCase } from "../../../usecases/deliveries/listNotificationDeliveries-usecase.ts";
import { DELIVERY_STATUS } from "../../../usecases/stored-values.ts";
import { queryFlag } from "../../schemas/notification-schemas.ts";

const deliveryView = z.object({
	id: z.uuid(),
	channel: z.enum(["email", "push"]),
	title: z.string(),
	status: z.enum(DELIVERY_STATUS),
	attempts: z.number().int(),
	lastError: z.string().nullable(),
	willRetry: z.boolean(),
	createdAt: z.string(),
	sentAt: z.string().nullable(),
});

export function listNotificationDeliveriesController(
	useCase: ListNotificationDeliveriesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/deliveries",
			{
				schema: {
					operationId: "listNotificationDeliveries",
					summary: "Envios por e-mail e push, com as falhas",
					querystring: pageQuery.extend({ failedOnly: queryFlag }),
					response: { 200: pageOf(deliveryView), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query),
		);
	};
}
