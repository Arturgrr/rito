import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListDocumentTemplatesUseCase } from "../../../usecases/templates/listDocumentTemplates-usecase.ts";
import { templateListItem } from "../../schemas/template-schemas.ts";

export function listDocumentTemplatesController(
	useCase: ListDocumentTemplatesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/templates",
			{
				schema: {
					operationId: "listDocumentTemplates",
					summary: "Modelos do escritório",
					response: {
						200: z.array(templateListItem),
						...errorResponses,
					},
				},
			},
			(request) => useCase.execute(ctxOf(request)),
		);
	};
}
