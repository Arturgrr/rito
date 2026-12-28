import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { LinkCourtNoticeUseCase } from "../../../usecases/notices/linkCourtNotice-usecase.ts";

export function linkCourtNoticeController(
	useCase: LinkCourtNoticeUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.put(
			"/notices/:id/link",
			{
				schema: {
					operationId: "linkCourtNotice",
					summary: "Vincula a publicação a um caso ou processo, ou desvincula",
					params: idParams,
					body: z.object({
						caseId: z.uuid().nullable(),
						proceedingId: z.uuid().nullable().default(null),
					}),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.params.id, request.body);
				return reply.status(204).send(null);
			},
		);
	};
}
