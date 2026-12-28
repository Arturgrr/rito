import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DeleteDocumentUseCase } from "../../../usecases/documents/deleteDocument-usecase.ts";

export function deleteDocumentController(
	useCase: DeleteDocumentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/:id",
			{
				schema: {
					operationId: "deleteDocument",
					summary: "Exclui um rascunho",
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
