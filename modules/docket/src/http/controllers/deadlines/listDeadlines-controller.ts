import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListDeadlinesUseCase } from "../../../usecases/deadlines/listDeadlines-usecase.ts";
import {
	deadlineView,
	flag,
	statusList,
} from "../../schemas/deadline-schemas.ts";

export function listDeadlinesController(
	useCase: ListDeadlinesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/",
			{
				schema: {
					operationId: "listDeadlines",
					summary: "Prazos, do que vence antes para o que vence depois",
					querystring: pageQuery.extend({
						status: statusList,
						caseId: z.uuid().optional(),
						noticeId: z.uuid().optional(),
						from: z.iso.date().optional(),
						to: z.iso.date().optional(),
						overdue: flag,
						needsReading: flag,
					}),
					response: { 200: pageOf(deadlineView), ...errorResponses },
				},
			},
			(request) => {
				const { page, pageSize, ...filter } = request.query;
				return useCase.execute(ctxOf(request), filter, { page, pageSize });
			},
		);
	};
}
