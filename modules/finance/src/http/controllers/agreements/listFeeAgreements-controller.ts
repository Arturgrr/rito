import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListFeeAgreementsUseCase } from "../../../usecases/agreements/listFeeAgreements-usecase.ts";
import { agreement } from "../../schemas/agreement-schemas.ts";
import { byClientAndCase, cents } from "../../schemas/entry-schemas.ts";

export function listFeeAgreementsController(
	useCase: ListFeeAgreementsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/agreements",
			{
				schema: {
					operationId: "listFeeAgreements",
					summary: "Contratos de honorários",
					querystring: pageQuery.extend({
						...byClientAndCase,
						status: z.enum(["active", "closed"]).optional(),
					}),
					response: {
						200: pageOf(
							agreement.extend({
								paidCents: cents,
								openCents: cents.describe(
									"Saldo das parcelas já criadas. No mensal, inclui os próximos 12 meses",
								),
								overdueCents: cents,
							}),
						),
						...errorResponses,
					},
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query),
		);
	};
}
