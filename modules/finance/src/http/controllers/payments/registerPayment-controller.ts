import { civilDate, ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { paymentMethod } from "../../../usecases/payments/payment-views.ts";
import type { RegisterPaymentUseCase } from "../../../usecases/payments/registerPayment-usecase.ts";
import {
	idempotencyKey,
	notes,
	positiveCents,
} from "../../schemas/entry-schemas.ts";
import { installment } from "../../schemas/installment-schemas.ts";
import { paymentBase } from "../../schemas/payment-schemas.ts";

export function registerPaymentController(
	useCase: RegisterPaymentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/installments/:id/payments",
			{
				schema: {
					operationId: "registerPayment",
					summary: "Registra um pagamento, inteiro ou parcial",
					params: idParams,
					body: z.object({
						idempotencyKey,
						amountCents: positiveCents,
						receivedOn: civilDate,
						method: paymentMethod,
						notes: notes.default(null),
					}),
					response: {
						201: z.object({ payment: paymentBase, installment }),
						...errorResponses,
					},
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(
						await useCase.execute(
							ctxOf(request),
							request.params.id,
							request.body,
						),
					),
		);
	};
}
