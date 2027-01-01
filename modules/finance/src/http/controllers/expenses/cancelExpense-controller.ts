import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CancelExpenseUseCase } from "../../../usecases/expenses/cancelExpense-usecase.ts";
import { reasonBody } from "../../schemas/entry-schemas.ts";
import { expense } from "../../schemas/expense-schemas.ts";

export function cancelExpenseController(
	useCase: CancelExpenseUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/expenses/:id/cancel",
			{
				schema: {
					operationId: "cancelExpense",
					summary: "Cancela uma despesa lançada por engano",
					params: idParams,
					body: reasonBody,
					response: { 200: expense, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body.reason),
		);
	};
}
