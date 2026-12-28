import { defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { ListDocumentTemplatesForAgentUseCase } from "../../usecases/templates/listDocumentTemplatesForAgent-usecase.ts";

export const listDocumentTemplatesTool = (
	useCase: ListDocumentTemplatesForAgentUseCase,
) =>
	defineAgentTool({
		name: "list_document_templates",
		title: "Listar modelos de documento",
		description:
			"Lista os modelos do escritório que podem ser usados em `create_document_draft`. Não mostra o texto nem altera modelo.",
		effect: "read",
		input: z.object({}),
		run: (ctx) => useCase.execute(ctx),
	});
