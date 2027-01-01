import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { UpdateClientUseCase } from "../../../usecases/clients/updateClient-usecase.ts";
import { clientDetail, clientFields } from "../../schemas/client-schemas.ts";

export function updateClientController(
	useCase: UpdateClientUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.patch(
			"/:id",
			{
				schema: {
					operationId: "updateClient",
					summary: "Altera o cadastro de um cliente",
					params: idParams,
					body: clientFields.partial(),
					response: { 200: clientDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
