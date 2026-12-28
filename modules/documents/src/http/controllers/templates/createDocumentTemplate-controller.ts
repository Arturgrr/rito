import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CreateDocumentTemplateUseCase } from "../../../usecases/templates/createDocumentTemplate-usecase.ts";
import { TEXT_BODY_LIMIT } from "../../schemas/document-schemas.ts";
import { templateBody, templateView } from "../../schemas/template-schemas.ts";

export function createDocumentTemplateController(
	useCase: CreateDocumentTemplateUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/templates",
			{
				bodyLimit: TEXT_BODY_LIMIT,
				schema: {
					operationId: "createDocumentTemplate",
					summary: "Cria um modelo",
					body: templateBody,
					response: { 201: templateView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
