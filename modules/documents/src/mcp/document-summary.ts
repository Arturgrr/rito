import type { DocumentView } from "../usecases/documents/document-views.ts";

export function summarizeDocument(document: DocumentView) {
	return {
		id: document.id,
		title: document.title,
		kind: document.kind,
		status: document.status,
		caseId: document.caseId,
		clientId: document.clientId,
		latestVersion: document.latestVersion.number,
		filedOn: document.filing?.filedOn ?? null,
		updatedAt: document.updatedAt,
	};
}
