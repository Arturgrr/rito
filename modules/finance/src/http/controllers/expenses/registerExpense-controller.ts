import { civilDate, ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { RegisterExpenseUseCase } from "../../../usecases/expenses/registerExpense-usecase.ts";
import {
	description,
	idempotencyKey,
	positiveCents,
} from "../../schemas/entry-schemas.ts";
import { expense } from "../../schemas/expense-schemas.ts";

export function registerExpenseController(
	useCase: RegisterExpenseUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/expenses",
			{
				schema: {
					operationId: "registerExpense",
					summary: "Registra uma despesa",
					body: z.object({
						idempotencyKey,
						description,
						amountCents: positiveCents,
						spentOn: civilDate,
						clientId: z.uuid().nullable().default(null),
						caseId: z.uuid().nullable().default(null),
						reimbursable: z.boolean().default(false),
					}),
					response: { 201: expense, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
