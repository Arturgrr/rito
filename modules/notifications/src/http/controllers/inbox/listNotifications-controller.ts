import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListNotificationsUseCase } from "../../../usecases/inbox/listNotifications-usecase.ts";
import { ALERT_CATEGORIES } from "../../../usecases/stored-values.ts";
import { queryFlag } from "../../schemas/notification-schemas.ts";

const notificationView = z.object({
	id: z.uuid(),
	category: z.enum(ALERT_CATEGORIES),
	title: z.string(),
	body: z.string().nullable(),
	/** Tela do Rito para abrir. */
	path: z.string(),
	readAt: z.string().nullable(),
	createdAt: z.string(),
});

export function listNotificationsController(
	useCase: ListNotificationsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/",
			{
				schema: {
					operationId: "listNotifications",
					summary: "Avisos da pessoa conectada",
					querystring: pageQuery.extend({ unreadOnly: queryFlag }),
					response: { 200: pageOf(notificationView), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query),
		);
	};
}
