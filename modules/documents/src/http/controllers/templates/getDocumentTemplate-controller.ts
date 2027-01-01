import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { GetDocumentTemplateUseCase } from "../../../usecases/templates/getDocumentTemplate-usecase.ts";
import { templateView } from "../../schemas/template-schemas.ts";

export function getDocumentTemplateController(
	useCase: GetDocumentTemplateUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/templates/:id",
			{
				schema: {
					operationId: "getDocumentTemplate",
					summary: "Modelo com o texto",
					params: idParams,
					response: { 200: templateView, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
