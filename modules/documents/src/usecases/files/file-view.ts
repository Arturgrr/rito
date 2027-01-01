import type { FileRecord } from "../../repositories/file-repository.ts";

export interface FileView {
	id: string;
	caseId: string | null;
	clientId: string | null;
	name: string;
	mediaType: string;
	sizeBytes: number;
	sha256: string;
	uploadedByUserId: string;
	createdAt: string;
}

export function toFileView(row: FileRecord): FileView {
	return {
		id: row.id,
		caseId: row.caseId,
		clientId: row.clientId,
		name: row.name,
		mediaType: row.mediaType,
		sizeBytes: row.sizeBytes,
		sha256: row.sha256,
		uploadedByUserId: row.uploadedByUserId,
		createdAt: row.createdAt.toISOString(),
	};
}
