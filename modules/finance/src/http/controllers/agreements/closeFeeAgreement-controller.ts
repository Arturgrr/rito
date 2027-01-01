import { civilDate, ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { CloseFeeAgreementUseCase } from "../../../usecases/agreements/closeFeeAgreement-usecase.ts";
import { agreementDetail } from "../../schemas/agreement-schemas.ts";
import { reason } from "../../schemas/entry-schemas.ts";

export function closeFeeAgreementController(
	useCase: CloseFeeAgreementUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/agreements/:id/close",
			{
				schema: {
					operationId: "closeFeeAgreement",
					summary: "Encerra o contrato",
					description:
						"Cancela as parcelas em aberto previstas para depois de `endsOn`, pelo vencimento original. As anteriores continuam devidas, mesmo adiadas, e êxito já lançado nunca é cancelado. Se o contrato já tinha um fim anterior, ele é mantido. Confira antes em `closing-preview`.",
					params: idParams,
					body: z.object({
						endsOn: civilDate,
						reason: reason.nullable().default(null),
					}),
					response: { 200: agreementDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
