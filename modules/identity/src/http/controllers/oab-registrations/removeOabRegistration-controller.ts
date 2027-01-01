import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { RemoveOabRegistrationUseCase } from "../../../usecases/oab-registrations/removeOabRegistration-usecase.ts";

export function removeOabRegistrationController(
	useCase: RemoveOabRegistrationUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/oab-registrations/:id",
			{
				schema: {
					operationId: "removeOabRegistration",
					summary: "Deixa de monitorar uma OAB",
					params: idParams,
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);
	};
}
