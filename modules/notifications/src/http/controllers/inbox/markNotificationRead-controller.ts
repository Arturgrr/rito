import { ctxOf, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { MarkNotificationReadUseCase } from "../../../usecases/inbox/markNotificationRead-usecase.ts";
import { noContent } from "../../schemas/notification-schemas.ts";

export function markNotificationReadController(
	useCase: MarkNotificationReadUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/read",
			{
				schema: {
					operationId: "markNotificationRead",
					summary: "Marca um aviso como lido",
					params: idParams,
					response: noContent,
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);
	};
}
