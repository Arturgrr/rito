import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ReopenDocumentUseCase } from "../../../usecases/documents/reopenDocument-usecase.ts";

export function reopenDocumentController(
	useCase: ReopenDocumentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/:id/approval",
			{
				schema: {
					operationId: "reopenDocument",
					summary: "Desfaz a aprovação e volta a rascunho",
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
