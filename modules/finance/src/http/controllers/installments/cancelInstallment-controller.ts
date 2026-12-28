import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CancelInstallmentUseCase } from "../../../usecases/installments/cancelInstallment-usecase.ts";
import { reasonBody } from "../../schemas/entry-schemas.ts";
import { installment } from "../../schemas/installment-schemas.ts";

export function cancelInstallmentController(
	useCase: CancelInstallmentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/installments/:id/cancel",
			{
				schema: {
					operationId: "cancelInstallment",
					summary: "Deixa de cobrar o que falta de uma parcela",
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
