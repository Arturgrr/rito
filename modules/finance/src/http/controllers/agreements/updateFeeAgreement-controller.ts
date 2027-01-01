import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { UpdateFeeAgreementUseCase } from "../../../usecases/agreements/updateFeeAgreement-usecase.ts";
import { agreementDetail } from "../../schemas/agreement-schemas.ts";
import { description, notes } from "../../schemas/entry-schemas.ts";

export function updateFeeAgreementController(
	useCase: UpdateFeeAgreementUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.patch(
			"/agreements/:id",
			{
				schema: {
					operationId: "updateFeeAgreement",
					summary: "Altera a descrição ou a observação do contrato",
					params: idParams,
					body: z
						.object({ description, notes })
						.partial()
						.refine((data) => Object.keys(data).length > 0, {
							message: "Informe o que mudar.",
						}),
					response: { 200: agreementDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
