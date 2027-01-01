import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ApproveDocumentUseCase } from "../../../usecases/documents/approveDocument-usecase.ts";

export function approveDocumentController(
	useCase: ApproveDocumentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/approval",
			{
				schema: {
					operationId: "approveDocument",
					summary: "Aprova uma versão e congela o texto e os dados",
					params: idParams,
					body: z.object({ version: z.number().int().min(1) }),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(
					ctxOf(request),
					request.params.id,
					request.body.version,
				);
				return reply.status(204).send(null);
			},
		);
	};
}
