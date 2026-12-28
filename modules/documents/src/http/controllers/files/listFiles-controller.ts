import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListFilesUseCase } from "../../../usecases/files/listFiles-usecase.ts";
import { fileListItem } from "../../schemas/file-schemas.ts";

export function listFilesController(
	useCase: ListFilesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/files",
			{
				schema: {
					operationId: "listFiles",
					summary: "Arquivos anexados a casos e clientes",
					querystring: pageQuery.extend({
						query: z.string().trim().min(1).max(100).optional(),
						caseId: z.uuid().optional(),
						clientId: z.uuid().optional(),
					}),
					response: { 200: pageOf(fileListItem), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query),
		);
	};
}
