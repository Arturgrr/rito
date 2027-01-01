import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { PreviewDocumentUseCase } from "../../../usecases/documents/previewDocument-usecase.ts";
import { previewView, versionQuery } from "../../schemas/document-schemas.ts";

export function previewDocumentController(
	useCase: PreviewDocumentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/:id/preview",
			{
				schema: {
					operationId: "previewDocument",
					summary:
						"Documento preenchido, em HTML seguro, e os campos que faltam",
					params: idParams,
					querystring: versionQuery,
					response: { 200: previewView, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(
					ctxOf(request),
					request.params.id,
					request.query.version,
				),
		);
	};
}
