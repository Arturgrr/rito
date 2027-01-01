import type { ModuleDb } from "@rito/db";
import type { Logger } from "@rito/module-kit";
import type { FileStorage } from "../../providers/storage-provider.ts";
import type { DocumentsDeps } from "../documents/links.ts";
import { CheckFileStorageUseCase } from "./checkFileStorage-usecase.ts";
import { DeleteFileUseCase } from "./deleteFile-usecase.ts";
import { DownloadFileUseCase } from "./downloadFile-usecase.ts";
import { ListFilesUseCase } from "./listFiles-usecase.ts";
import { PurgeDeletedFilesUseCase } from "./purgeDeletedFiles-usecase.ts";
import { MAX_FILE_BYTES } from "./spool-upload.ts";
import { UploadFileUseCase } from "./uploadFile-usecase.ts";

/** Anexos são só para pessoa: nenhum destes usecases aceita agente de IA. */
export function createFileUseCases(input: {
	db: ModuleDb;
	/** Contratos dos outros módulos. */
	contracts: DocumentsDeps;
	logger: Logger;
	/** `null` quando nem S3 nem pasta local foram configurados. */
	storage: FileStorage | null;
	maxFileBytes?: number;
	now?: () => Date;
}) {
	const deps = {
		...input,
		maxFileBytes: input.maxFileBytes ?? MAX_FILE_BYTES,
		now: input.now ?? (() => new Date()),
	};
	return {
		checkFileStorage: new CheckFileStorageUseCase(deps),
		deleteFile: new DeleteFileUseCase(deps),
		downloadFile: new DownloadFileUseCase(deps),
		listFiles: new ListFilesUseCase(deps),
		purgeDeletedFiles: new PurgeDeletedFilesUseCase(deps),
		uploadFile: new UploadFileUseCase(deps),
	};
}

export type FileUseCases = ReturnType<typeof createFileUseCases>;
