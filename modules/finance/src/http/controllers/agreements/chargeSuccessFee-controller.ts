import { civilDate, ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ChargeSuccessFeeUseCase } from "../../../usecases/agreements/chargeSuccessFee-usecase.ts";
import { agreementDetail } from "../../schemas/agreement-schemas.ts";
import { idempotencyKey, positiveCents } from "../../schemas/entry-schemas.ts";

export function chargeSuccessFeeController(
	useCase: ChargeSuccessFeeUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/agreements/:id/success-fee",
			{
				schema: {
					operationId: "chargeSuccessFee",
					summary: "Lança a parcela de êxito sobre o valor obtido",
					description:
						"O percentual do contrato é aplicado à base; meio centavo arredonda para cima.",
					params: idParams,
					body: z.object({
						idempotencyKey,
						baseCents: positiveCents,
						dueOn: civilDate,
					}),
					response: { 200: agreementDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
