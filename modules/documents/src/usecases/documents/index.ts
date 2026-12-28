import type { ModuleDb } from "@rito/db";
import type { Logger } from "@rito/module-kit";
import type { GetDocumentTemplateUseCase } from "../templates/getDocumentTemplate-usecase.ts";
import { AddDocumentVersionUseCase } from "./addDocumentVersion-usecase.ts";
import { ApproveDocumentUseCase } from "./approveDocument-usecase.ts";
import { CreateDocumentUseCase } from "./createDocument-usecase.ts";
import { DeleteDocumentUseCase } from "./deleteDocument-usecase.ts";
import { DownloadDocumentDocxUseCase } from "./downloadDocumentDocx-usecase.ts";
import { GetDocumentUseCase } from "./getDocument-usecase.ts";
import type { DocumentsDeps } from "./links.ts";
import { ListDocumentFieldsUseCase } from "./listDocumentFields-usecase.ts";
import { ListDocumentsUseCase } from "./listDocuments-usecase.ts";
import { ListDocumentsByCaseUseCase } from "./listDocumentsByCase-usecase.ts";
import { ListDocumentVersionsUseCase } from "./listDocumentVersions-usecase.ts";
import { PreviewDocumentUseCase } from "./previewDocument-usecase.ts";
import { PreviewDocumentTextUseCase } from "./previewDocumentText-usecase.ts";
import { RecordDocumentFilingUseCase } from "./recordDocumentFiling-usecase.ts";
import { ReopenDocumentUseCase } from "./reopenDocument-usecase.ts";
import { UpdateDocumentUseCase } from "./updateDocument-usecase.ts";

export function createDocumentUseCases(input: {
	db: ModuleDb;
	/** Contratos dos outros módulos. */
	contracts: DocumentsDeps;
	getTemplate: GetDocumentTemplateUseCase;
	logger: Logger;
	now?: () => Date;
}) {
	const deps = { ...input, now: input.now ?? (() => new Date()) };
	return {
		addDocumentVersion: new AddDocumentVersionUseCase(deps),
		approveDocument: new ApproveDocumentUseCase(deps),
		createDocument: new CreateDocumentUseCase(deps),
		deleteDocument: new DeleteDocumentUseCase(deps),
		downloadDocumentDocx: new DownloadDocumentDocxUseCase(deps),
		getDocument: new GetDocumentUseCase(deps),
		listDocumentFields: new ListDocumentFieldsUseCase(),
		listDocuments: new ListDocumentsUseCase(deps),
		listDocumentsByCase: new ListDocumentsByCaseUseCase(deps),
		listDocumentVersions: new ListDocumentVersionsUseCase(deps),
		previewDocument: new PreviewDocumentUseCase(deps),
		previewDocumentText: new PreviewDocumentTextUseCase(deps),
		recordDocumentFiling: new RecordDocumentFilingUseCase(deps),
		reopenDocument: new ReopenDocumentUseCase(deps),
		updateDocument: new UpdateDocumentUseCase(deps),
	};
}

export type DocumentUseCases = ReturnType<typeof createDocumentUseCases>;
