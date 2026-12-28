import { defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { SearchClientsUseCase } from "../../usecases/clients/searchClients-usecase.ts";

export const searchClientsTool = (useCase: SearchClientsUseCase) =>
	defineAgentTool({
		name: "search_clients",
		title: "Procurar clientes",
		description:
			"Procura clientes do escritório por parte do nome, ou pelo CPF ou CNPJ completo. Use para achar o `id` " +
			"antes de consultar o cliente ou os casos dele. O documento vem sempre parcialmente oculto. Não cadastra nem altera cliente.",
		effect: "read",
		input: z.object({
			query: z.string().trim().min(2).max(100),
			limit: z.number().int().min(1).max(20).default(10),
		}),
		run: async (ctx, { query, limit }) => ({
			clients: await useCase.execute(ctx, query, limit),
		}),
	});
