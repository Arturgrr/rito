import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { UpdateDocumentTemplateUseCase } from "../../../usecases/templates/updateDocumentTemplate-usecase.ts";
import { TEXT_BODY_LIMIT } from "../../schemas/document-schemas.ts";
import { templateBody, templateView } from "../../schemas/template-schemas.ts";

export function updateDocumentTemplateController(
	useCase: UpdateDocumentTemplateUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.put(
			"/templates/:id",
			{
				bodyLimit: TEXT_BODY_LIMIT,
				schema: {
					operationId: "updateDocumentTemplate",
					summary: "Altera um modelo",
					params: idParams,
					body: templateBody.extend({ revision: z.number().int().min(1) }),
					response: { 200: templateView, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
