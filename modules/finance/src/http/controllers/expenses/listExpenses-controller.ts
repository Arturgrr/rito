import { ctxOf, errorResponses, pageOf, pageQuery } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListExpensesUseCase } from "../../../usecases/expenses/listExpenses-usecase.ts";
import { byClientAndCase, byPeriod } from "../../schemas/entry-schemas.ts";
import { expense } from "../../schemas/expense-schemas.ts";

export function listExpensesController(
	useCase: ListExpensesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/expenses",
			{
				schema: {
					operationId: "listExpenses",
					summary: "Despesas, inclusive as canceladas",
					querystring: pageQuery.extend({
						...byClientAndCase,
						...byPeriod,
						reimbursable: z.stringbool().optional(),
					}),
					response: { 200: pageOf(expense), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query),
		);
	};
}
