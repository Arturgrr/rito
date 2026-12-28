import { defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { DescribeClientForAgentUseCase } from "../../usecases/clients/describeClientForAgent-usecase.ts";

export const getClientTool = (useCase: DescribeClientForAgentUseCase) =>
	defineAgentTool({
		name: "get_client",
		title: "Ver cliente",
		description:
			"Mostra o resumo de um cliente e quais dados ainda faltam para qualificar a parte numa peça. Não mostra CPF, " +
			"RG, endereço, telefone nem e-mail: ao redigir, deixe um espaço para a pessoa preencher no Rito. Não altera nada.",
		effect: "read",
		input: z.object({ clientId: z.uuid() }),
		run: (ctx, { clientId }) => useCase.execute(ctx, clientId),
	});
