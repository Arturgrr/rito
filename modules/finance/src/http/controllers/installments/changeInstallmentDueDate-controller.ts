import { civilDate, ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ChangeInstallmentDueDateUseCase } from "../../../usecases/installments/changeInstallmentDueDate-usecase.ts";
import { installment } from "../../schemas/installment-schemas.ts";

export function changeInstallmentDueDateController(
	useCase: ChangeInstallmentDueDateUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/installments/:id/due-date",
			{
				schema: {
					operationId: "changeInstallmentDueDate",
					summary: "Muda o vencimento de uma parcela em aberto",
					params: idParams,
					body: z.object({ dueOn: civilDate }),
					response: { 200: installment, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body.dueOn),
		);
	};
}
