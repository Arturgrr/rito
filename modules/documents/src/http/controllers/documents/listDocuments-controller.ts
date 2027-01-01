import { documentStatus } from "@rito/contracts";
import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListDocumentsUseCase } from "../../../usecases/documents/listDocuments-usecase.ts";
import { documentListItem } from "../../schemas/document-schemas.ts";

export function listDocumentsController(
	useCase: ListDocumentsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/",
			{
				schema: {
					operationId: "listDocuments",
					summary: "Documentos do escritório",
					querystring: pageQuery.extend({
						query: z.string().trim().min(1).max(100).optional(),
						status: documentStatus.optional(),
						caseId: z.uuid().optional(),
						clientId: z.uuid().optional(),
					}),
					response: { 200: pageOf(documentListItem), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query),
		);
	};
}
