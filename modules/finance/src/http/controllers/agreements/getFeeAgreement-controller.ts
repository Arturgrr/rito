import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { GetFeeAgreementUseCase } from "../../../usecases/agreements/getFeeAgreement-usecase.ts";
import { agreementDetail } from "../../schemas/agreement-schemas.ts";

export function getFeeAgreementController(
	useCase: GetFeeAgreementUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/agreements/:id",
			{
				schema: {
					operationId: "getFeeAgreement",
					summary: "Contrato com parcelas e pagamentos",
					params: idParams,
					response: { 200: agreementDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
