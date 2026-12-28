import { courtCode } from "@rito/contracts";
import {
	civilDate,
	ctxOf,
	errorResponses,
	pageOf,
	pageQuery,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListCourtNoticesUseCase } from "../../../usecases/notices/listCourtNotices-usecase.ts";
import { noticeItem } from "../../schemas/notice-schemas.ts";

const queryBoolean = z
	.enum(["true", "false"])
	.transform((value) => value === "true");

export function listCourtNoticesController(
	useCase: ListCourtNoticesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/notices",
			{
				schema: {
					operationId: "listCourtNotices",
					summary: "Lista publicações, das mais novas para as mais antigas",
					querystring: pageQuery.extend({
						handled: queryBoolean.optional(),
						courtCode: courtCode.optional(),
						from: civilDate.optional(),
						to: civilDate.optional(),
						caseId: z.uuid().optional(),
						proceedingId: z.uuid().optional(),
						text: z.string().trim().min(1).max(200).optional(),
					}),
					response: { 200: pageOf(noticeItem), ...errorResponses },
				},
			},
			(request) => {
				const { page, pageSize, ...filter } = request.query;
				return useCase.execute(ctxOf(request), filter, { page, pageSize });
			},
		);
	};
}
