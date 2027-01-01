import { civilDate, defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { ListReceivablesForAgentUseCase } from "../../usecases/installments/listReceivablesForAgent-usecase.ts";
import { formatCents } from "../../usecases/money.ts";
import { HIDDEN_CASES_NOTE } from "../hidden-cases-note.ts";
import { LIST_LIMIT } from "../list-limit.ts";

export const listReceivablesTool = (useCase: ListReceivablesForAgentUseCase) =>
	defineAgentTool({
		name: "list_receivables",
		title: "Honorários a receber",
		description: `Lista parcelas de honorários em aberto, da mais antiga para a mais nova, com cliente, vencimento, valor cheio (amount), já pago (alreadyPaid) e o que falta receber (remaining). Mostra até 50; totalRemaining soma o que falta em todas. Sem \`until\`, vai até 30 dias à frente; as vencidas sempre entram. Só consulta: não registra pagamento nem envia cobrança. ${HIDDEN_CASES_NOTE}`,
		effect: "read",
		input: z.object({
			until: civilDate
				.optional()
				.describe("Vencimento até este dia, AAAA-MM-DD"),
			overdueOnly: z.boolean().default(false).describe("Só as vencidas"),
		}),
		async run(ctx, input) {
			const { until, totalOpenCents, receivables } = await useCase.execute(
				ctx,
				input,
			);
			return {
				until,
				count: receivables.length,
				totalRemaining: formatCents(totalOpenCents),
				truncated: receivables.length > LIST_LIMIT,
				items: receivables.slice(0, LIST_LIMIT).map((row) => ({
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
	});
