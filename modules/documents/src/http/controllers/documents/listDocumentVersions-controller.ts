import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListDocumentVersionsUseCase } from "../../../usecases/documents/listDocumentVersions-usecase.ts";
import { versionView } from "../../schemas/document-schemas.ts";

export function listDocumentVersionsController(
	useCase: ListDocumentVersionsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/:id/versions",
			{
				schema: {
					operationId: "listDocumentVersions",
					summary: "Versões do documento e quem escreveu cada uma",
					params: idParams,
					response: { 200: z.array(versionView), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
