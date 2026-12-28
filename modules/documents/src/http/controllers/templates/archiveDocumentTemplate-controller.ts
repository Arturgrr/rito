import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ArchiveDocumentTemplateUseCase } from "../../../usecases/templates/archiveDocumentTemplate-usecase.ts";

export function archiveDocumentTemplateController(
	useCase: ArchiveDocumentTemplateUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/templates/:id",
			{
				schema: {
					operationId: "archiveDocumentTemplate",
					summary: "Arquiva um modelo",
					params: idParams,
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);
	};
}
