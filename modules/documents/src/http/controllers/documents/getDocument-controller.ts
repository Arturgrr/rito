import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { GetDocumentUseCase } from "../../../usecases/documents/getDocument-usecase.ts";
import { documentWithContent } from "../../schemas/document-schemas.ts";

export function getDocumentController(
	useCase: GetDocumentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/:id",
			{
				schema: {
					operationId: "getDocument",
					summary: "Documento com o texto da versão atual",
					params: idParams,
					response: { 200: documentWithContent, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
