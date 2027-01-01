import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GetFinanceSummaryUseCase } from "../../../usecases/summary/getFinanceSummary-usecase.ts";
import { cents } from "../../schemas/entry-schemas.ts";

export function getFinanceSummaryController(
	useCase: GetFinanceSummaryUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/summary",
			{
				schema: {
					operationId: "getFinanceSummary",
					summary: "Recebido, previsto, atrasado e despesas de um mês",
					description:
						"Previsto é o valor das parcelas que vencem no mês, pagas ou não. Atrasado soma o que venceu até o fim do mês, inclusive de meses anteriores, e segue em aberto hoje. Pagamento estornado não conta em mês nenhum.",
					querystring: z.object({
						month: z
							.string()
							.regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
							.optional()
							.describe("AAAA-MM. Padrão: mês atual"),
					}),
					response: {
						200: z.object({
							month: z.string(),
							receivedCents: cents,
							expectedCents: cents,
							overdueCents: cents,
							expensesCents: cents,
							reimbursableExpensesCents: cents.describe(
								"Parte das despesas que o cliente deve reembolsar",
							),
						}),
						...errorResponses,
					},
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query.month),
		);
	};
}
