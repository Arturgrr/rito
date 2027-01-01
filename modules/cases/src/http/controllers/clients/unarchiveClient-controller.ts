import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { UnarchiveClientUseCase } from "../../../usecases/clients/unarchiveClient-usecase.ts";
import { clientDetail } from "../../schemas/client-schemas.ts";

export function unarchiveClientController(
	useCase: UnarchiveClientUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/unarchive",
			{
				schema: {
					operationId: "unarchiveClient",
					summary: "Tira um cliente do arquivo",
					params: idParams,
					response: { 200: clientDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
