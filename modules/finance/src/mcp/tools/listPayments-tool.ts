import { civilDate, defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import { formatCents } from "../../usecases/money.ts";
import type { ListPaymentsUseCase } from "../../usecases/payments/listPayments-usecase.ts";
import { HIDDEN_CASES_NOTE } from "../hidden-cases-note.ts";
import { LIST_LIMIT } from "../list-limit.ts";

export const listPaymentsTool = (useCase: ListPaymentsUseCase) =>
	defineAgentTool({
		name: "list_payments",
		title: "Pagamentos recebidos",
		description: `Lista o que os clientes já pagaram, do mais novo para o mais antigo, com cliente, dia, valor e forma. Use para "quem pagou este mês?" ou "o que o cliente X já pagou?". \`reversed\` verdadeiro é pagamento estornado: não conte como recebido. Mostra até ${LIST_LIMIT}; \`total\` diz quantos existem. Só consulta: não registra nem estorna. ${HIDDEN_CASES_NOTE}`,
		effect: "read",
		input: z.object({
			from: civilDate.optional().describe("Recebidos desde este dia"),
			to: civilDate.optional().describe("Recebidos até este dia"),
			clientId: z.uuid().optional().describe("Id vindo de search_clients"),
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
					receivedOn: row.receivedOn,
					amount: formatCents(row.amountCents),
					method: row.method,
					reversed: row.reversedAt !== null,
				})),
			};
		},
	});
