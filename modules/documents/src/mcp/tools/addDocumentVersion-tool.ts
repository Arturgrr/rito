import { defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { AddDocumentVersionUseCase } from "../../usecases/documents/addDocumentVersion-usecase.ts";
import { agentContent, CONTENT_FORMAT } from "../agent-content.ts";

export const addDocumentVersionTool = (useCase: AddDocumentVersionUseCase) =>
	defineAgentTool({
		name: "add_document_version",
		title: "Propor nova versão do rascunho",
		description:
			"Acrescenta uma versão nova, com o texto COMPLETO, a um documento que ainda é rascunho. As versões anteriores continuam " +
			"guardadas. Informe em `baseVersion` a versão que você leu; se alguém salvou depois, a chamada é recusada e você deve ler " +
			`de novo. Não funciona em documento aprovado ou protocolado. ${CONTENT_FORMAT}`,
		effect: "draft",
		input: z.object({
			documentId: z.uuid(),
			baseVersion: z.number().int().min(1),
			content: agentContent,
			note: z
				.string()
				.trim()
				.max(500)
				.optional()
				.describe("O que mudou, em uma frase, para a pessoa que vai revisar."),
		}),
		run: async (ctx, { documentId, ...data }) => {
			const version = await useCase.execute(ctx, documentId, data);
			return {
				documentId,
				version: version.number,
				status: "draft",
				next: "Uma pessoa precisa revisar e aprovar na tela do Rito.",
			};
		},
	});
