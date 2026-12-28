import { type AgentTool, defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { ClientService } from "./core/client-service.ts";

export function clientTools(service: ClientService): readonly AgentTool[] {
	return [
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
				clients: await service.api.search(ctx, query, limit),
			}),
		}),
		defineAgentTool({
			name: "get_client",
			title: "Ver cliente",
			description:
				"Mostra o resumo de um cliente e quais dados ainda faltam para qualificar a parte numa peça. Não mostra CPF, " +
				"RG, endereço, telefone nem e-mail: ao redigir, deixe um espaço para a pessoa preencher no Rito. Não altera nada.",
			effect: "read",
			input: z.object({ clientId: z.uuid() }),
			run: (ctx, { clientId }) => service.describeForAgent(ctx, clientId),
		}),
	];
}
