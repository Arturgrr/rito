import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListPaymentsUseCase } from "../../../usecases/payments/listPayments-usecase.ts";
import { byPeriod, names } from "../../schemas/entry-schemas.ts";
import { paymentBase } from "../../schemas/payment-schemas.ts";

export function listPaymentsController(
	useCase: ListPaymentsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/payments",
			{
				schema: {
					operationId: "listPayments",
					summary: "Pagamentos recebidos, inclusive os estornados",
					querystring: pageQuery.extend({
						...byPeriod,
						clientId: z.uuid().optional(),
					}),
					response: {
						200: pageOf(
							paymentBase.extend({
								installmentId: z.uuid(),
								agreementId: z.uuid(),
								clientId: z.uuid(),
								caseId: z.uuid().nullable(),
								...names,
								description: z.string(),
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
