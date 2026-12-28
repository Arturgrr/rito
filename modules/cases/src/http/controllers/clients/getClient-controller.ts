import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { GetClientUseCase } from "../../../usecases/clients/getClient-usecase.ts";
import { clientDetail } from "../../schemas/client-schemas.ts";

export function getClientController(
	useCase: GetClientUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/:id",
			{
				schema: {
					operationId: "getClient",
					summary: "Cadastro completo de um cliente",
					params: idParams,
					response: { 200: clientDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
