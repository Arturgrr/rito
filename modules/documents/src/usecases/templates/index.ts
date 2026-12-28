import type { ModuleDb } from "@rito/db";
import { ArchiveDocumentTemplateUseCase } from "./archiveDocumentTemplate-usecase.ts";
import { CreateDocumentTemplateUseCase } from "./createDocumentTemplate-usecase.ts";
import { GetDocumentTemplateUseCase } from "./getDocumentTemplate-usecase.ts";
import { ListDocumentTemplatesUseCase } from "./listDocumentTemplates-usecase.ts";
import { ListDocumentTemplatesForAgentUseCase } from "./listDocumentTemplatesForAgent-usecase.ts";
import { UpdateDocumentTemplateUseCase } from "./updateDocumentTemplate-usecase.ts";

/** Modelos são do escritório: agente de IA lê, só pessoa cria, altera ou arquiva. */
export function createTemplateUseCases(deps: { db: ModuleDb }) {
	return {
		archiveDocumentTemplate: new ArchiveDocumentTemplateUseCase(deps),
		createDocumentTemplate: new CreateDocumentTemplateUseCase(deps),
		getDocumentTemplate: new GetDocumentTemplateUseCase(deps),
		listDocumentTemplates: new ListDocumentTemplatesUseCase(deps),
		listDocumentTemplatesForAgent: new ListDocumentTemplatesForAgentUseCase(
			deps,
		),
		updateDocumentTemplate: new UpdateDocumentTemplateUseCase(deps),
	};
}

export type TemplateUseCases = ReturnType<typeof createTemplateUseCases>;
