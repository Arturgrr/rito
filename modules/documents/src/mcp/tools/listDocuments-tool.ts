import { documentStatus } from "@rito/contracts";
import { defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { ListDocumentsUseCase } from "../../usecases/documents/listDocuments-usecase.ts";
import { summarizeDocument } from "../document-summary.ts";

export const listDocumentsTool = (useCase: ListDocumentsUseCase) =>
	defineAgentTool({
		name: "list_documents",
		title: "Listar documentos",
		description:
			"Lista peças e outros documentos escritos no Rito, do mais recente para o mais antigo, com a situação " +
			"(draft = rascunho, approved = aprovado, filed = protocolado). Use para achar o `id`. Não mostra o texto, " +
			"não lista anexos e não altera nada.",
		effect: "read",
		input: z.object({
			query: z.string().trim().min(2).max(100).optional(),
			caseId: z.uuid().optional(),
			status: documentStatus.optional(),
			page: z.number().int().min(1).max(1000).default(1),
		}),
		run: async (ctx, filter) => {
			const { items, total } = await useCase.execute(ctx, {
				...filter,
				pageSize: 20,
			});
			return {
				documents: items.map(summarizeDocument),
				total,
				page: filter.page,
			};
		},
	});
