import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { RemoveProceedingUseCase } from "../../../usecases/proceedings/removeProceeding-usecase.ts";

export function removeProceedingController(
	useCase: RemoveProceedingUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/proceedings/:id",
			{
				schema: {
					operationId: "removeProceeding",
					summary:
						"Remove um processo cadastrado errado, se não tiver andamentos",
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
