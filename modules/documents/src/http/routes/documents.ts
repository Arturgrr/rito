import multipart from "@fastify/multipart";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { DocumentUseCases } from "../../usecases/documents/index.ts";
import type { FileUseCases } from "../../usecases/files/index.ts";
import type { TemplateUseCases } from "../../usecases/templates/index.ts";
import { addDocumentVersionController } from "../controllers/documents/addDocumentVersion-controller.ts";
import { approveDocumentController } from "../controllers/documents/approveDocument-controller.ts";
import { createDocumentController } from "../controllers/documents/createDocument-controller.ts";
import { deleteDocumentController } from "../controllers/documents/deleteDocument-controller.ts";
import { downloadDocumentDocxController } from "../controllers/documents/downloadDocumentDocx-controller.ts";
import { getDocumentController } from "../controllers/documents/getDocument-controller.ts";
import { getDocumentVersionController } from "../controllers/documents/getDocumentVersion-controller.ts";
import { listDocumentFieldsController } from "../controllers/documents/listDocumentFields-controller.ts";
import { listDocumentsController } from "../controllers/documents/listDocuments-controller.ts";
import { listDocumentVersionsController } from "../controllers/documents/listDocumentVersions-controller.ts";
import { previewDocumentController } from "../controllers/documents/previewDocument-controller.ts";
import { previewDocumentTextController } from "../controllers/documents/previewDocumentText-controller.ts";
import { recordDocumentFilingController } from "../controllers/documents/recordDocumentFiling-controller.ts";
import { reopenDocumentController } from "../controllers/documents/reopenDocument-controller.ts";
import { updateDocumentController } from "../controllers/documents/updateDocument-controller.ts";
import { deleteFileController } from "../controllers/files/deleteFile-controller.ts";
import { downloadFileController } from "../controllers/files/downloadFile-controller.ts";
import { listFilesController } from "../controllers/files/listFiles-controller.ts";
import { uploadFileController } from "../controllers/files/uploadFile-controller.ts";
import { archiveDocumentTemplateController } from "../controllers/templates/archiveDocumentTemplate-controller.ts";
import { createDocumentTemplateController } from "../controllers/templates/createDocumentTemplate-controller.ts";
import { getDocumentTemplateController } from "../controllers/templates/getDocumentTemplate-controller.ts";
import { listDocumentTemplatesController } from "../controllers/templates/listDocumentTemplates-controller.ts";
import { updateDocumentTemplateController } from "../controllers/templates/updateDocumentTemplate-controller.ts";

export function documentsRoutes(useCases: {
	documents: DocumentUseCases;
	templates: TemplateUseCases;
	files: FileUseCases;
}): FastifyPluginAsyncZod {
	const { documents, templates, files } = useCases;
	return async (app) => {
		await app.register(multipart, {
			limits: {
				// Um byte a mais: quem recusa, com mensagem própria, é o usecase.
				fileSize: files.uploadFile.maxFileBytes + 1,
				files: 1,
				fields: 5,
				parts: 6,
				headerPairs: 50,
			},
			throwFileSizeLimit: false,
		});

		app.register(listDocumentsController(documents.listDocuments));
		app.register(createDocumentController(documents.createDocument));
		app.register(getDocumentController(documents.getDocument));
		app.register(updateDocumentController(documents.updateDocument));
		app.register(deleteDocumentController(documents.deleteDocument));
		app.register(
			listDocumentVersionsController(documents.listDocumentVersions),
		);
		app.register(getDocumentVersionController(documents.getDocument));
		app.register(addDocumentVersionController(documents.addDocumentVersion));
		app.register(approveDocumentController(documents.approveDocument));
		app.register(reopenDocumentController(documents.reopenDocument));
		app.register(
			recordDocumentFilingController(documents.recordDocumentFiling),
		);
		app.register(previewDocumentController(documents.previewDocument));
		app.register(
			downloadDocumentDocxController(documents.downloadDocumentDocx),
		);
		app.register(previewDocumentTextController(documents.previewDocumentText));
		app.register(listDocumentFieldsController(documents.listDocumentFields));
		app.register(
			listDocumentTemplatesController(templates.listDocumentTemplates),
		);
		app.register(
			createDocumentTemplateController(templates.createDocumentTemplate),
		);
		app.register(getDocumentTemplateController(templates.getDocumentTemplate));
		app.register(
			updateDocumentTemplateController(templates.updateDocumentTemplate),
		);
		app.register(
			archiveDocumentTemplateController(templates.archiveDocumentTemplate),
		);
		app.register(listFilesController(files.listFiles));
		app.register(uploadFileController(files.uploadFile));
		app.register(downloadFileController(files.downloadFile));
		app.register(deleteFileController(files.deleteFile));
	};
}
