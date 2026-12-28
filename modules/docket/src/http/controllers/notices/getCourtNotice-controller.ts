import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { GetCourtNoticeUseCase } from "../../../usecases/notices/getCourtNotice-usecase.ts";
import { noticeDetail } from "../../schemas/notice-schemas.ts";

export function getCourtNoticeController(
	useCase: GetCourtNoticeUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/notices/:id",
			{
				schema: {
					operationId: "getCourtNotice",
					summary: "Publicação completa, com histórico",
					params: idParams,
					response: { 200: noticeDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
