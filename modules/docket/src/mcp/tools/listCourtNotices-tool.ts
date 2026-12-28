import { courtCode } from "@rito/contracts";
import { type AgentTool, civilDate, defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { ListNoticesForAgentUseCase } from "../../usecases/notices/listNoticesForAgent-usecase.ts";

const MAX_ITEMS = 20;

export const listCourtNoticesTool = (
	useCase: ListNoticesForAgentUseCase,
): AgentTool =>
	defineAgentTool({
		name: "list_court_notices",
		title: "Listar publicações dos tribunais",
		description:
			"Lista publicações e intimações do DJEN, das mais novas para as mais antigas. Use para saber o que chegou ou o que falta tratar (handled=false). Traz só um trecho; o texto está em get_court_notice. Não marca como tratada nem dá ciência. Publicação ainda sem caso vem só com datas e tribunal (`withheld` diz por quê) e fica fora da busca por texto: se `unlinkedNotSearched` for verdadeiro, conte isso à pessoa. `ownershipDoubtful` quer dizer que veio por OAB parecida: peça à pessoa para conferir se é dela. Se `freshness.reliable` for falso, avise a pessoa que a lista pode estar incompleta.",
		effect: "read",
		input: z.object({
			handled: z
				.boolean()
				.optional()
				.describe("false: só as que ninguém tratou ainda"),
			court: courtCode.optional().describe("Sigla, por exemplo TJMG"),
			from: civilDate.optional().describe("Disponibilizada a partir de"),
			to: civilDate.optional().describe("Disponibilizada até"),
			caseId: z.uuid().optional(),
			text: z
				.string()
				.trim()
				.min(2)
				.max(100)
				.optional()
				.describe("Palavra do texto, órgão ou número do processo"),
			limit: z.number().int().min(1).max(MAX_ITEMS).default(10),
		}),
		run: (ctx, { limit, court, ...filter }) =>
			useCase.execute(ctx, { ...filter, courtCode: court }, limit),
	});
