import { cnjNumber, courtCode } from "@rito/contracts";
import { civilDate, ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { RegisterCourtNoticeUseCase } from "../../../usecases/notices/registerCourtNotice-usecase.ts";
import { noticeDetail } from "../../schemas/notice-schemas.ts";

export function registerCourtNoticeController(
	useCase: RegisterCourtNoticeUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/notices",
			{
				schema: {
					operationId: "registerCourtNotice",
					summary: "Cadastra uma publicação achada fora das consultas",
					body: z.object({
						courtCode,
						cnjNumber: cnjNumber.nullable().default(null),
						availableOn: civilDate,
						kind: z.string().trim().min(2).max(100),
						court: z.string().trim().max(300).nullable().default(null),
						text: z.string().trim().min(10).max(500_000),
						link: z.url().max(1_000).nullable().default(null),
					}),
					response: { 201: noticeDetail, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
