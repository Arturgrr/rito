import { defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { CreateDocumentUseCase } from "../../usecases/documents/createDocument-usecase.ts";
import { documentKind } from "../../usecases/documents/document-kind.ts";
import { agentContent, CONTENT_FORMAT } from "../agent-content.ts";

export const createDocumentDraftTool = (useCase: CreateDocumentUseCase) =>
	defineAgentTool({
		name: "create_document_draft",
		title: "Criar rascunho de documento",
		description:
			"Cria um rascunho para a pessoa revisar, a partir de um texto (`content`) ou de um modelo (`templateId`), nunca dos dois. " +
			"Não aprova, não envia e não protocola: isso só a pessoa faz. Confira lei, súmula e jurisprudência citadas e avise " +
			`que o rascunho precisa de revisão. ${CONTENT_FORMAT}`,
		effect: "draft",
		input: z.object({
			title: z.string().trim().min(3).max(200),
			kind: documentKind,
			caseId: z.uuid().optional(),
			clientId: z.uuid().optional(),
			content: agentContent.optional(),
			templateId: z.uuid().optional(),
		}),
		run: async (ctx, input) => {
			const { id } = await useCase.execute(ctx, input);
			return {
				documentId: id,
				version: 1,
				status: "draft",
				next: "Uma pessoa precisa revisar e aprovar na tela do Rito.",
			};
		},
	});
