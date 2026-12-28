import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { MarkCourtNoticeUnhandledUseCase } from "../../../usecases/notices/markCourtNoticeUnhandled-usecase.ts";
import { noticeNote } from "../../schemas/notice-schemas.ts";

export function markCourtNoticeUnhandledController(
	useCase: MarkCourtNoticeUnhandledUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/notices/:id/unhandle",
			{
				schema: {
					operationId: "markCourtNoticeUnhandled",
					summary: "Volta a publicação para não tratada",
					params: idParams,
					body: z.object({ note: noticeNote }),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(
					ctxOf(request),
					request.params.id,
					request.body.note,
				);
				return reply.status(204).send(null);
			},
		);
	};
}
