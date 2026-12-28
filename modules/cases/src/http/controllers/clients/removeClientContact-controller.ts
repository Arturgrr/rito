import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { RemoveClientContactUseCase } from "../../../usecases/clients/removeClientContact-usecase.ts";
import { contactParams } from "../../schemas/client-schemas.ts";

export function removeClientContactController(
	useCase: RemoveClientContactUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/:id/contacts/:contactId",
			{
				schema: {
					operationId: "removeClientContact",
					summary: "Remove um contato do cliente",
					params: contactParams,
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(
					ctxOf(request),
					request.params.id,
					request.params.contactId,
				);
				return reply.status(204).send(null);
			},
		);
	};
}
