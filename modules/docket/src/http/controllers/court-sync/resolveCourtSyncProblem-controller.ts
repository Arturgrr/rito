import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ResolveCourtSyncProblemUseCase } from "../../../usecases/court-sync/resolveCourtSyncProblem-usecase.ts";

export function resolveCourtSyncProblemController(
	useCase: ResolveCourtSyncProblemUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/sync/problems/:id/resolve",
			{
				schema: {
					operationId: "resolveCourtSyncProblem",
					summary: "Diz que uma pessoa conferiu uma pendência das consultas",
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
