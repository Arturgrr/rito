import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DeleteFileUseCase } from "../../../usecases/files/deleteFile-usecase.ts";

export function deleteFileController(
	useCase: DeleteFileUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/files/:id",
			{
				schema: {
					operationId: "deleteFile",
					summary: "Exclui um arquivo",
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
