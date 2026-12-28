import {
	type AgentTool,
	addDays,
	civilDate,
	defineAgentTool,
} from "@rito/module-kit";
import { z } from "zod";
import type { FinanceService } from "./core/finance-service.ts";
import { formatCents } from "./core/money.ts";

const LIST_LIMIT = 50;
const SCOPE =
	"Valores de casos sigilosos não liberados para agentes nunca entram nestes números.";

export function financeTools(service: FinanceService): AgentTool[] {
	return [
		defineAgentTool({
			name: "get_finance_summary",
			title: "Resumo financeiro do mês",
			description: `Mostra quanto o escritório recebeu, previa receber, tem em atraso e gastou em um mês. Sem \`month\`, usa o mês atual. Só consulta: não lança, altera nem cobra nada. ${SCOPE}`,
			effect: "read",
			input: z.object({
				month: z
					.string()
					.regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
					.optional()
					.describe("AAAA-MM"),
			}),
			async run(ctx, { month }) {
				const summary = await service.monthlySummary(ctx, month);
				return {
					month: summary.month,
					received: formatCents(summary.receivedCents),
					expected: formatCents(summary.expectedCents),
					overdue: formatCents(summary.overdueCents),
					expenses: formatCents(summary.expensesCents),
					reimbursableExpenses: formatCents(summary.reimbursableExpensesCents),
					notes: `Recebido: pagamentos do mês. Previsto: parcelas que vencem no mês, pagas ou não. Atrasado: tudo que venceu até o fim do mês e segue em aberto hoje. ${SCOPE}`,
				};
			},
		}),
		defineAgentTool({
			name: "list_receivables",
			title: "Honorários a receber",
			description: `Lista parcelas de honorários em aberto, da mais antiga para a mais nova, com cliente, vencimento, valor cheio (amount), já pago (alreadyPaid) e o que falta receber (remaining). Mostra até 50; totalRemaining soma o que falta em todas. Sem \`until\`, vai até 30 dias à frente; as vencidas sempre entram. Só consulta: não registra pagamento nem envia cobrança. ${SCOPE}`,
			effect: "read",
			input: z.object({
				until: civilDate
					.optional()
					.describe("Vencimento até este dia, AAAA-MM-DD"),
				overdueOnly: z.boolean().default(false).describe("Só as vencidas"),
			}),
			async run(ctx, input) {
				const until = input.until ?? addDays(service.today(), 30);
				const rows = await service.installments.receivablesWithNames(ctx, {
					until,
					overdueOnly: input.overdueOnly,
				});
				return {
					until,
					count: rows.length,
					totalRemaining: formatCents(
						rows.reduce((sum, row) => sum + row.openCents, 0),
					),
					truncated: rows.length > LIST_LIMIT,
					items: rows.slice(0, LIST_LIMIT).map((row) => ({
						client: row.clientName,
						case: row.caseTitle,
						description: row.description,
						dueOn: row.dueOn,
						overdue: row.status === "overdue",
						amount: formatCents(row.amountCents),
						alreadyPaid: formatCents(row.paidCents),
						remaining: formatCents(row.openCents),
					})),
				};
			},
		}),
	];
}
