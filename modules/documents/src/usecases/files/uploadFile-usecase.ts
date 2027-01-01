import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	type Logger,
	type RequestContext,
} from "@rito/module-kit";
import {
	type FileStorage,
	newObjectKey,
} from "../../providers/storage-provider.ts";
import { FileRepository } from "../../repositories/file-repository.ts";
import { assertLinks, type DocumentsDeps } from "../documents/links.ts";
import { safeFileName } from "./file-name.ts";
import { detectFileType } from "./file-type.ts";
import { type FileView, toFileView } from "./file-view.ts";
import { spoolUpload } from "./spool-upload.ts";
import { onStorage, requireStorage } from "./storage-access.ts";

export class UploadFileUseCase {
	/** A rota precisa do limite para recusar antes de ler o envio. */
	readonly maxFileBytes: number;
	readonly #db: ModuleDb;
	readonly #contracts: DocumentsDeps;
	readonly #logger: Logger;
	readonly #storage: FileStorage | null;
	readonly #now: () => Date;

	constructor(deps: {
		db: ModuleDb;
		contracts: DocumentsDeps;
		logger: Logger;
		storage: FileStorage | null;
		maxFileBytes: number;
		now: () => Date;
	}) {
		this.maxFileBytes = deps.maxFileBytes;
		this.#db = deps.db;
		this.#contracts = deps.contracts;
		this.#logger = deps.logger;
		this.#storage = deps.storage;
		this.#now = deps.now;
	}

	async execute(
		ctx: RequestContext,
		data: {
			caseId: string | null;
			clientId: string | null;
			name: string;
			source: Readable;
		},
	): Promise<FileView> {
		assertHuman(ctx, "file.upload");
		const { userId } = ctx.actor;
		const storage = requireStorage(this.#storage);
		const { caseId, clientId } = data;
		if (!caseId && !clientId) {
			throw new AppError(
				"invalid_input",
				"Ligue o arquivo a um caso ou a um cliente.",
			);
		}
		await assertLinks(this.#contracts, ctx, {
			caseId,
			clientId,
			proceedingId: null,
			oabRegistrationId: null,
		});
		const name = safeFileName(data.name);
		const directory = await mkdtemp(join(tmpdir(), "rito-upload-"));
		try {
			const path = join(directory, "file");
			const { size, sha256 } = await spoolUpload(
				data.source,
				path,
				this.maxFileBytes,
			);
			const file = await open(path);
			const mediaType = await detectFileType(file, size, name).finally(() =>
				file.close(),
			);
			const storageKey = newObjectKey(ctx.tenantId);
			// A chave é gravada antes do envio. Se o servidor cair no meio, `purgeDeletedFiles` acha os bytes.
			const id = await this.#db.run(ctx, ({ tx }) =>
				new FileRepository(tx).createPending({
					tenantId: ctx.tenantId,
					caseId,
					clientId,
					name,
					mediaType,
					sizeBytes: size,
					sha256,
					storageKey,
					uploadedByUserId: userId,
				}),
			);
			try {
				await onStorage(this.#logger, () =>
					storage.put(storageKey, { path, size, mediaType }),
				);
				return await this.#db.run(ctx, async ({ tx, audit }) => {
					const row = await new FileRepository(tx).markStored(id, this.#now());
					if (!row) throw new Error("pending file not found");
					await audit({
						action: "file.uploaded",
						entityType: "file",
						entityId: id,
						summary: "Arquivo anexado.",
					});
					return toFileView(row);
				});
			} catch (error) {
				await storage
					.delete(storageKey)
					.catch((cleanup) =>
						this.#logger.error(
							{ err: cleanup, fileId: id },
							"failed upload left for the purge job",
						),
					);
				throw error;
			}
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	}
}
