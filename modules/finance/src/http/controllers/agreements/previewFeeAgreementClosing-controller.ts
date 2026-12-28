import { civilDate, ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { PreviewFeeAgreementClosingUseCase } from "../../../usecases/agreements/previewFeeAgreementClosing-usecase.ts";
import { cents } from "../../schemas/entry-schemas.ts";
import { installmentBase } from "../../schemas/installment-schemas.ts";

export function previewFeeAgreementClosingController(
	useCase: PreviewFeeAgreementClosingUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/agreements/:id/closing-preview",
			{
				schema: {
					operationId: "previewFeeAgreementClosing",
					summary: "Mostra o que seria cancelado ao encerrar o contrato",
					params: idParams,
					querystring: z.object({ endsOn: civilDate }),
					response: {
						200: z.object({
							endsOn: civilDate.describe(
								"Fim que vai valer: o do contrato, se for antes do pedido",
							),
							cancelledCents: cents,
							installments: z.array(
								installmentBase.pick({
									id: true,
									description: true,
									dueOn: true,
									openCents: true,
								}),
							),
						}),
						...errorResponses,
					},
				},
			},
			(request) =>
				useCase.execute(
					ctxOf(request),
					request.params.id,
					request.query.endsOn,
				),
		);
	};
}
