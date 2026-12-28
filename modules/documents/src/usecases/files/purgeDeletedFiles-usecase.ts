import type { ModuleDb } from "@rito/db";
import {
	assertNotAgent,
	type Logger,
	type RequestContext,
} from "@rito/module-kit";
import type { FileStorage } from "../../providers/storage-provider.ts";
import { FileRepository } from "../../repositories/file-repository.ts";

/** Tempo para se arrepender de uma exclusão. */
const KEEP_DELETED_MS = 30 * 24 * 60 * 60 * 1000;
/** Bem mais que o envio mais demorado. Depois disso, registro pendente é de envio que caiu. */
const PENDING_UPLOAD_MS = 24 * 60 * 60 * 1000;
const PURGE_BATCH = 200;

/**
 * Apaga os bytes do que foi excluído há mais de 30 dias, cujo registro fica marcado com `purgedAt`, e
 * de envio que caiu no meio, cujo registro some. Se cair aqui, a próxima vez apaga de novo sem efeito.
 */
export class PurgeDeletedFilesUseCase {
	readonly #db: ModuleDb;
	readonly #logger: Logger;
	readonly #storage: FileStorage | null;
	readonly #now: () => Date;

	constructor(deps: {
		db: ModuleDb;
		logger: Logger;
		storage: FileStorage | null;
		now: () => Date;
	}) {
		this.#db = deps.db;
		this.#logger = deps.logger;
		this.#storage = deps.storage;
		this.#now = deps.now;
	}

	async execute(ctx: RequestContext): Promise<void> {
		assertNotAgent(ctx, "file.purge");
		const storage = this.#storage;
		if (!storage) {
			this.#logger.warn("deleted files not purged: no storage configured");
			return;
		}
		const ago = (ms: number) => new Date(this.#now().getTime() - ms);
		const limits = {
			deletedUntil: ago(KEEP_DELETED_MS),
			pendingUntil: ago(PENDING_UPLOAD_MS),
		};
		let failed = 0;
		let last: string | undefined;
		while (true) {
			const batch = await this.#db.run(ctx, ({ tx }) =>
				new FileRepository(tx).listToPurge(limits, {
					afterId: last,
					limit: PURGE_BATCH,
				}),
			);
			for (const { id, storageKey, storedAt } of batch) {
				last = id;
				try {
					await storage.delete(storageKey);
				} catch (error) {
					failed += 1;
					this.#logger.error({ err: error, fileId: id }, "file purge failed");
					continue;
				}
				await this.#db.run(ctx, async ({ tx, audit }) => {
					const files = new FileRepository(tx);
					if (!storedAt) {
						await files.deletePending(id);
						return;
					}
					if (!(await files.markPurged(id, this.#now()))) return;
					await audit({
						action: "file.purged",
						entityType: "file",
						entityId: id,
						summary:
							"Conteúdo de arquivo excluído há mais de 30 dias foi apagado.",
					});
				});
			}
			if (batch.length < PURGE_BATCH) break;
		}
		if (failed > 0) {
			throw new Error(`${failed} arquivo(s) excluído(s) não foram apagados.`);
		}
	}
}
