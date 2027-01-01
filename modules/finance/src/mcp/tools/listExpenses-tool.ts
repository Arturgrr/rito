import { civilDate, defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { ListExpensesUseCase } from "../../usecases/expenses/listExpenses-usecase.ts";
import { formatCents } from "../../usecases/money.ts";
import { HIDDEN_CASES_NOTE } from "../hidden-cases-note.ts";
import { LIST_LIMIT } from "../list-limit.ts";

export const listExpensesTool = (useCase: ListExpensesUseCase) =>
	defineAgentTool({
		name: "list_expenses",
		title: "Despesas do escritório",
		description: `Lista as despesas lançadas, da mais nova para a mais antiga. \`reimbursable\` verdadeiro é custa que o cliente deve devolver. \`cancelled\` verdadeiro é lançamento cancelado: não some. Mostra até ${LIST_LIMIT}; \`total\` diz quantas existem. Só consulta: não lança nem cancela. ${HIDDEN_CASES_NOTE}`,
		effect: "read",
		input: z.object({
			from: civilDate.optional().describe("Gastos desde este dia"),
			to: civilDate.optional().describe("Gastos até este dia"),
			clientId: z.uuid().optional().describe("Id vindo de search_clients"),
			caseId: z.uuid().optional().describe("Id vindo de search_cases"),
			reimbursable: z.boolean().optional().describe("Só as reembolsáveis"),
		}),
		async run(ctx, input) {
			const { items, total } = await useCase.execute(ctx, {
				...input,
				page: 1,
				pageSize: LIST_LIMIT,
			});
			return {
				total,
				truncated: total > items.length,
				items: items.map((row) => ({
					client: row.clientName,
					case: row.caseTitle,
					description: row.description,
					spentOn: row.spentOn,
					amount: formatCents(row.amountCents),
					reimbursable: row.reimbursable,
					cancelled: row.cancelledAt !== null,
				})),
			};
		},
	});
