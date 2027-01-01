import { ctxOf, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { RemovePushDeviceUseCase } from "../../../usecases/push/removePushDevice-usecase.ts";
import { noContent } from "../../schemas/notification-schemas.ts";

export function removePushDeviceController(
	useCase: RemovePushDeviceUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/push/subscriptions/:id",
			{
				schema: {
					operationId: "removePushDevice",
					summary: "Desativa o push em outro aparelho",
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
