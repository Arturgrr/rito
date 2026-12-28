import { type AgentTool, defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { DescribeSyncForAgentUseCase } from "../../usecases/court-sync/describeSyncForAgent-usecase.ts";

export const getSyncStatusTool = (
	useCase: DescribeSyncForAgentUseCase,
): AgentTool =>
	defineAgentTool({
		name: "get_sync_status",
		title: "Situação das consultas aos tribunais",
		description:
			"Diz se as consultas automáticas ao DJEN e ao DataJud estão em dia, e o que elas cobrem: `coverage` `oab` pega qualquer processo da advogada; `proceedings_only` quer dizer que não há OAB cadastrada, e publicação de processo não cadastrado não aparece; `none`, que nada é consultado. Use antes de afirmar que não há publicação ou andamento novo. Sempre conte à pessoa quando uma fonte estiver atrasada, com falha ou nunca consultada, e que o DataJud costuma estar semanas atrás. Não faz a consulta.",
		effect: "read",
		input: z.object({}),
		run: (ctx) => useCase.execute(ctx),
	});
