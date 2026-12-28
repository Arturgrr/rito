import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListInstallmentsUseCase } from "../../../usecases/installments/listInstallments-usecase.ts";
import { byClientAndCase, byPeriod } from "../../schemas/entry-schemas.ts";
import { installment } from "../../schemas/installment-schemas.ts";

export function listInstallmentsController(
	useCase: ListInstallmentsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/installments",
			{
				schema: {
					operationId: "listInstallments",
					summary: "Parcelas de honorários",
					description:
						"`receivable` são todas as em aberto, inclusive vencidas. `from` e `to` filtram o vencimento.",
					querystring: pageQuery.extend({
						...byClientAndCase,
						...byPeriod,
						status: z
							.enum(["receivable", "overdue", "paid", "cancelled"])
							.optional(),
					}),
					response: { 200: pageOf(installment), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query),
		);
	};
}
