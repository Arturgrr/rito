import { defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import { formatCents } from "../../usecases/money.ts";
import type { GetFinanceSummaryUseCase } from "../../usecases/summary/getFinanceSummary-usecase.ts";
import { HIDDEN_CASES_NOTE } from "../hidden-cases-note.ts";

export const getFinanceSummaryTool = (useCase: GetFinanceSummaryUseCase) =>
	defineAgentTool({
		name: "get_finance_summary",
		title: "Resumo financeiro do mês",
		description: `Mostra quanto o escritório recebeu, previa receber, tem em atraso e gastou em um mês. Sem \`month\`, usa o mês atual. Só consulta: não lança, altera nem cobra nada. ${HIDDEN_CASES_NOTE}`,
		effect: "read",
		input: z.object({
			month: z
				.string()
				.regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
				.optional()
				.describe("AAAA-MM"),
		}),
		async run(ctx, { month }) {
			const summary = await useCase.execute(ctx, month);
			return {
				month: summary.month,
				received: formatCents(summary.receivedCents),
				expected: formatCents(summary.expectedCents),
				overdue: formatCents(summary.overdueCents),
				expenses: formatCents(summary.expensesCents),
				reimbursableExpenses: formatCents(summary.reimbursableExpensesCents),
				notes: `Recebido: pagamentos do mês. Previsto: parcelas que vencem no mês, pagas ou não. Atrasado: tudo que venceu até o fim do mês e segue em aberto hoje. ${HIDDEN_CASES_NOTE}`,
			};
		},
	});
