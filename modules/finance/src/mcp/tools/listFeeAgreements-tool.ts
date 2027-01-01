import { defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { ListFeeAgreementsUseCase } from "../../usecases/agreements/listFeeAgreements-usecase.ts";
import { formatBasisPoints, formatCents } from "../../usecases/money.ts";
import { HIDDEN_CASES_NOTE } from "../hidden-cases-note.ts";
import { LIST_LIMIT } from "../list-limit.ts";

export const listFeeAgreementsTool = (useCase: ListFeeAgreementsUseCase) =>
	defineAgentTool({
		name: "list_fee_agreements",
		title: "Contratos de honorários",
		description: `Lista os contratos de honorários com o combinado e quanto já foi pago, falta pagar e está em atraso. Use para "quanto o cliente X me deve?" ou "quais contratos são de êxito?". \`amount\` é o total do contrato; em \`monthly\`, é o valor de cada mês. Os valores somam só as parcelas já criadas. Mostra até ${LIST_LIMIT}; \`total\` diz quantos existem. Só consulta: não cria, altera nem encerra contrato. ${HIDDEN_CASES_NOTE}`,
		effect: "read",
		input: z.object({
			clientId: z.uuid().optional().describe("Id vindo de search_clients"),
			caseId: z.uuid().optional().describe("Id vindo de search_cases"),
			status: z
				.enum(["active", "closed"])
				.optional()
				.describe("Sem isto, traz ativos e encerrados"),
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
					kind: row.kind,
					status: row.status,
					amount:
						row.amountCents === null ? null : formatCents(row.amountCents),
					successFee:
						row.successFeeBps === null
							? null
							: formatBasisPoints(row.successFeeBps),
					paid: formatCents(row.paidCents),
					open: formatCents(row.openCents),
					overdue: formatCents(row.overdueCents),
				})),
			};
		},
	});
