import type { ModuleDb } from "@rito/db";
import {
	assertHuman,
	type Logger,
	type RequestContext,
} from "@rito/module-kit";
import {
	type FileFilter,
	FileRepository,
} from "../../repositories/file-repository.ts";
import { type DocumentsDeps, withLinkNames } from "../documents/links.ts";
import { toFileView } from "./file-view.ts";

export class ListFilesUseCase {
	readonly #db: ModuleDb;
	readonly #contracts: DocumentsDeps;
	readonly #logger: Logger;

	constructor(deps: {
		db: ModuleDb;
		contracts: DocumentsDeps;
		logger: Logger;
	}) {
		this.#db = deps.db;
		this.#contracts = deps.contracts;
		this.#logger = deps.logger;
	}

	async execute(
		ctx: RequestContext,
		input: FileFilter & { page: number; pageSize: number },
	) {
		assertHuman(ctx, "file.list");
		const { page, pageSize, ...filter } = input;
		const { rows, total } = await this.#db.run(ctx, ({ tx }) =>
			new FileRepository(tx).list(filter, { page, pageSize }),
		);
		return {
			items: await withLinkNames(
				this.#contracts,
				ctx,
				this.#logger,
				rows.map(toFileView),
			),
			total,
			page,
			pageSize,
		};
	}
}
