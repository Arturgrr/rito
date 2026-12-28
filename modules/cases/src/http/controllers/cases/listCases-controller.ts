import { caseArea, caseStatus } from "@rito/contracts";
import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListCasesUseCase } from "../../../usecases/cases/listCases-usecase.ts";
import { caseListItem } from "../../schemas/case-schemas.ts";

export function listCasesController(
	useCase: ListCasesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/",
			{
				schema: {
					operationId: "listCases",
					summary:
						"Lista e busca casos por título, parte, cliente ou número do processo",
					querystring: pageQuery.extend({
						q: z.string().trim().max(200).optional(),
						status: caseStatus.optional(),
						area: caseArea.optional(),
						clientId: z.uuid().optional(),
					}),
					response: { 200: pageOf(caseListItem), ...errorResponses },
				},
			},
			(request) => {
				const { q, ...filter } = request.query;
				return useCase.execute(ctxOf(request), { ...filter, query: q });
			},
		);
	};
}
