import type { Logger, ModuleHealth } from "@rito/module-kit";
import type { FileStorage } from "../../providers/storage-provider.ts";

/** Diz se dá para anexar e baixar arquivos agora. */
export class CheckFileStorageUseCase {
	readonly #logger: Logger;
	readonly #storage: FileStorage | null;

	constructor(deps: { logger: Logger; storage: FileStorage | null }) {
		this.#logger = deps.logger;
		this.#storage = deps.storage;
	}

	async execute(): Promise<ModuleHealth> {
		if (!this.#storage) {
			return {
				status: "degraded",
				detail:
					"Armazenamento de arquivos não configurado: não dá para anexar nem baixar arquivos.",
			};
		}
		try {
			await this.#storage.check();
			return { status: "ok" };
		} catch (error) {
			this.#logger.error({ err: error }, "file storage check failed");
			return {
				status: "degraded",
				detail: "O armazenamento de arquivos não está respondendo.",
			};
		}
	}
}
