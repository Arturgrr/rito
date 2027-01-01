import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListClientsUseCase } from "../../../usecases/clients/listClients-usecase.ts";
import { clientListItem } from "../../schemas/client-schemas.ts";

export function listClientsController(
	useCase: ListClientsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/",
			{
				schema: {
					operationId: "listClients",
					summary: "Lista e busca clientes por nome, CPF ou CNPJ",
					querystring: pageQuery.extend({
						q: z.string().trim().max(200).optional(),
						archived: z.enum(["active", "archived", "all"]).default("active"),
					}),
					response: { 200: pageOf(clientListItem), ...errorResponses },
				},
			},
			(request) => {
				const { q, ...filter } = request.query;
				return useCase.execute(ctxOf(request), { ...filter, query: q });
			},
		);
	};
}
