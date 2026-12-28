import { deadlineStatus } from "@rito/contracts";
import { civilDate, defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { ListDeadlinesUseCase } from "../../usecases/deadlines/listDeadlines-usecase.ts";
import { briefDeadline } from "../deadline-views.ts";

const LIMIT = 30;

export const listDeadlinesTool = (useCase: ListDeadlinesUseCase) =>
	defineAgentTool({
		name: "list_deadlines",
		title: "Listar prazos",
		description:
			"Lista prazos do escritório, do que vence antes para o que vence depois. Use para saber o que vence hoje, na semana ou o que está vencido. `proposed` ainda não foi confirmado por uma pessoa: diga isso ao responder e repita os avisos. `earliestOn` é a data mais cedo possível enquanto ninguém confirma: use essa para dizer quando vence. `needsReading` é publicação para uma pessoa ler, com data provisória. Não confirma, altera nem cumpre prazo.",
		effect: "read",
		input: z.object({
			status: z
				.array(deadlineStatus)
				.max(4)
				.default(["proposed", "open"])
				.describe("Padrão: propostos e em aberto."),
			caseId: z.uuid().optional(),
			from: civilDate.optional(),
			to: civilDate.optional(),
			overdue: z.boolean().optional().describe("Só os vencidos."),
			page: z.number().int().min(1).default(1),
		}),
		async run(ctx, { page, ...filter }) {
			const found = await useCase.execute(ctx, filter, {
				page,
				pageSize: LIMIT,
			});
			return {
				total: found.total,
				page,
				hasMore: page * LIMIT < found.total,
				items: found.items.map(briefDeadline),
			};
		},
	});
