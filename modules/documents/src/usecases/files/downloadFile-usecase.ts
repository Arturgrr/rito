import type { ModuleDb } from "@rito/db";
import {
	assertHuman,
	type Logger,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import type { FileStorage } from "../../providers/storage-provider.ts";
import { FileRepository } from "../../repositories/file-repository.ts";
import { toFileView } from "./file-view.ts";
import { onStorage, requireStorage } from "./storage-access.ts";

export class DownloadFileUseCase {
	readonly #db: ModuleDb;
	readonly #logger: Logger;
	readonly #storage: FileStorage | null;

	constructor(deps: {
		db: ModuleDb;
		logger: Logger;
		storage: FileStorage | null;
	}) {
		this.#db = deps.db;
		this.#logger = deps.logger;
		this.#storage = deps.storage;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "file.download");
		const storage = requireStorage(this.#storage);
		const row = await this.#db.run(ctx, ({ tx }) =>
			new FileRepository(tx).findAvailable(id),
		);
		if (!row) throw notFound("Arquivo");
		return {
			file: toFileView(row),
			content: await onStorage(this.#logger, () => storage.get(row.storageKey)),
		};
	}
}
