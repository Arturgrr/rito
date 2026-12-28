import type { AgentTool } from "@rito/module-kit";
import type { DocumentUseCases } from "../usecases/documents/index.ts";
import type { TemplateUseCases } from "../usecases/templates/index.ts";
import { addDocumentVersionTool } from "./tools/addDocumentVersion-tool.ts";
import { createDocumentDraftTool } from "./tools/createDocumentDraft-tool.ts";
import { getDocumentTool } from "./tools/getDocument-tool.ts";
import { listDocumentsTool } from "./tools/listDocuments-tool.ts";
import { listDocumentTemplatesTool } from "./tools/listDocumentTemplates-tool.ts";

export function documentTools(
	documents: DocumentUseCases,
	templates: TemplateUseCases,
): readonly AgentTool[] {
	return [
		listDocumentsTool(documents.listDocuments),
		getDocumentTool(documents.getDocument),
		listDocumentTemplatesTool(templates.listDocumentTemplatesForAgent),
		createDocumentDraftTool(documents.createDocument),
		addDocumentVersionTool(documents.addDocumentVersion),
	];
}
