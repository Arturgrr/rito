import type { ModuleDb } from "@rito/db";
import type { Logger, RequestContext } from "@rito/module-kit";
import {
	type DocumentFilter,
	DocumentRepository,
} from "../../repositories/document-repository.ts";
import { toDocumentView } from "./document-views.ts";
import { type DocumentsDeps, withLinkNames } from "./links.ts";

export class ListDocumentsUseCase {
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
		input: Omit<DocumentFilter, "agentCaseIds"> & {
			page: number;
			pageSize: number;
		},
	) {
		const { page, pageSize, ...filter } = input;
		const agentCaseIds = await this.#agentCaseIds(ctx);
		const { rows, total } = await this.#db.run(ctx, ({ tx }) =>
			new DocumentRepository(tx).list(
				{ ...filter, agentCaseIds },
				{ page, pageSize },
			),
		);
		return {
			items: await withLinkNames(
				this.#contracts,
				ctx,
				this.#logger,
				rows.map((row) => toDocumentView(ctx, row)),
			),
			total,
			page,
			pageSize,
		};
	}

	/** Quem sabe se um caso está oculto para o agente é o módulo de casos. */
	async #agentCaseIds(ctx: RequestContext): Promise<string[] | null> {
		if (ctx.actor.kind !== "agent") return null;
		const linked = await this.#db.run(ctx, ({ tx }) =>
			new DocumentRepository(tx).listCaseIds(),
		);
		const visible = await this.#contracts.cases.getByIds(ctx, linked);
		return visible.map(({ id }) => id);
	}
}
