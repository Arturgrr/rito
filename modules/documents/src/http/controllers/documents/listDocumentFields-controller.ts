import { errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListDocumentFieldsUseCase } from "../../../usecases/documents/listDocumentFields-usecase.ts";
import { fieldView } from "../../schemas/document-schemas.ts";

export function listDocumentFieldsController(
	useCase: ListDocumentFieldsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/fields",
			{
				schema: {
					operationId: "listDocumentFields",
					summary: "Campos que um modelo ou documento pode usar",
					response: { 200: z.array(fieldView), ...errorResponses },
				},
			},
			() => useCase.execute(),
		);
	};
}
