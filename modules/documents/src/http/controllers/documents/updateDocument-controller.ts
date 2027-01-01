import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { UpdateDocumentUseCase } from "../../../usecases/documents/updateDocument-usecase.ts";
import { updateDocumentBody } from "../../schemas/document-schemas.ts";

export function updateDocumentController(
	useCase: UpdateDocumentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.patch(
			"/:id",
			{
				schema: {
					operationId: "updateDocument",
					summary: "Altera título, tipo e vínculos de um rascunho",
					params: idParams,
					body: updateDocumentBody,
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.params.id, request.body);
				return reply.status(204).send(null);
			},
		);
	};
}
