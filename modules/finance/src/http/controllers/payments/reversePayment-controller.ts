import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { ReversePaymentUseCase } from "../../../usecases/payments/reversePayment-usecase.ts";
import { reasonBody } from "../../schemas/entry-schemas.ts";
import { installment } from "../../schemas/installment-schemas.ts";

export function reversePaymentController(
	useCase: ReversePaymentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/payments/:id/reverse",
			{
				schema: {
					operationId: "reversePayment",
					summary: "Estorna um pagamento e reabre a parcela",
					params: idParams,
					body: reasonBody,
					response: { 200: installment, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body.reason),
		);
	};
}
