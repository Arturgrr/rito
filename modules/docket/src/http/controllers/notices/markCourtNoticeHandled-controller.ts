import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { MarkCourtNoticeHandledUseCase } from "../../../usecases/notices/markCourtNoticeHandled-usecase.ts";
import { noticeDismiss, noticeNote } from "../../schemas/notice-schemas.ts";

export function markCourtNoticeHandledController(
	useCase: MarkCourtNoticeHandledUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/notices/:id/handle",
			{
				schema: {
					operationId: "markCourtNoticeHandled",
					summary: "Marca a publicação como tratada",
					params: idParams,
					body: z.object({
						version: z.number().int().min(1),
						note: noticeNote,
						dismiss: noticeDismiss,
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
