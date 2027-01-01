import { defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { ListCasesUseCase } from "../../usecases/cases/listCases-usecase.ts";

export const searchCasesTool = (useCase: ListCasesUseCase) =>
	defineAgentTool({
		name: "search_cases",
		title: "Procurar casos",
		description:
			"Procura casos do escritório por título, parte contrária, nome do cliente ou número do processo. Use para achar " +
			"o `id` do caso antes de consultar ou anotar. Caso em segredo de justiça não liberado não aparece. Não abre nem altera caso.",
		effect: "read",
		input: z.object({
			query: z.string().trim().min(2).max(200),
			limit: z.number().int().min(1).max(20).default(10),
		}),
		async run(ctx, { query, limit }) {
			const { items, total } = await useCase.execute(ctx, {
				query,
				page: 1,
				pageSize: limit,
			});
			return {
				total,
				cases: items.map((item) => ({
					id: item.id,
					title: item.title,
					area: item.area,
					status: item.status,
					clients: item.clients,
					opposingParty: item.opposingParty,
					proceedings: item.proceedings.map(({ cnjNumber, courtCode }) => ({
						cnjNumber,
						courtCode,
					})),
				})),
			};
		},
	});
