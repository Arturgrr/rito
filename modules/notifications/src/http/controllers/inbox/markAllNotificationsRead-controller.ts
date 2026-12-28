import { ctxOf } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { MarkAllNotificationsReadUseCase } from "../../../usecases/inbox/markAllNotificationsRead-usecase.ts";
import { noContent } from "../../schemas/notification-schemas.ts";

export function markAllNotificationsReadController(
	useCase: MarkAllNotificationsReadUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/read-all",
			{
				schema: {
					operationId: "markAllNotificationsRead",
					summary:
						"Marca como lidos os avisos até o mais novo que a tela mostrou",
					body: z.object({ lastSeenId: z.uuid() }),
					response: noContent,
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.body.lastSeenId);
				return reply.status(204).send(null);
			},
		);
	};
}
