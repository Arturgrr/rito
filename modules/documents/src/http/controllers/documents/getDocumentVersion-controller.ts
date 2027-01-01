import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { GetDocumentUseCase } from "../../../usecases/documents/getDocument-usecase.ts";
import {
	documentWithContent,
	versionNumber,
} from "../../schemas/document-schemas.ts";

export function getDocumentVersionController(
	useCase: GetDocumentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/:id/versions/:number",
			{
				schema: {
					operationId: "getDocumentVersion",
					summary: "Texto de uma versão",
					params: idParams.extend({ number: versionNumber }),
					response: { 200: documentWithContent, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(
					ctxOf(request),
					request.params.id,
					request.params.number,
				),
		);
	};
}
