import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListAgentConnectionsUseCase } from "../../../usecases/agent-connections/listAgentConnections-usecase.ts";

const agentConnection = z.object({
	clientId: z.string(),
	name: z.string(),
	scopes: z.array(z.string()),
	connectedAt: z.string().nullable(),
});

export function listAgentConnectionsController(
	useCase: ListAgentConnectionsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/agent-connections",
			{
				schema: {
					operationId: "listAgentConnections",
					summary: "Agentes de IA autorizados pelo usuário",
					response: { 200: z.array(agentConnection), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request)),
		);
	};
}
