import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { ArchiveClientUseCase } from "../../../usecases/clients/archiveClient-usecase.ts";
import { clientDetail } from "../../schemas/client-schemas.ts";

export function archiveClientController(
	useCase: ArchiveClientUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/archive",
			{
				schema: {
					operationId: "archiveClient",
					summary: "Arquiva um cliente",
					params: idParams,
					response: { 200: clientDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
