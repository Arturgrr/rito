import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { RevokeAgentConnectionUseCase } from "../../../usecases/agent-connections/revokeAgentConnection-usecase.ts";

export function revokeAgentConnectionController(
	useCase: RevokeAgentConnectionUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/agent-connections",
			{
				schema: {
					operationId: "revokeAgentConnection",
					summary: "Revoga o acesso de um agente de IA",
					// O identificador pode ser uma URL, então vai na consulta e não no caminho.
					querystring: z.object({ clientId: z.string().min(1).max(2000) }),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.query.clientId);
				return reply.status(204).send(null);
			},
		);
	};
}
