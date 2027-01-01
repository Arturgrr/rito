import type { DocumentSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { DocumentRepository } from "../../repositories/document-repository.ts";
import { canSeeCase } from "./document-reading.ts";
import { toDocumentView } from "./document-views.ts";
import type { DocumentsDeps } from "./links.ts";

export class ListDocumentsByCaseUseCase {
	readonly #db: ModuleDb;
	readonly #contracts: DocumentsDeps;

	constructor(deps: { db: ModuleDb; contracts: DocumentsDeps }) {
		this.#db = deps.db;
		this.#contracts = deps.contracts;
	}

	async execute(
		ctx: RequestContext,
		caseId: string,
	): Promise<DocumentSummary[]> {
		if (!(await canSeeCase(this.#contracts, ctx, caseId))) return [];
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new DocumentRepository(tx).listByCase(caseId),
		);
		return rows
			.map((row) => toDocumentView(ctx, row))
			.map((view) => ({
				id: view.id,
				title: view.title,
				status: view.status,
				caseId: view.caseId,
				updatedAt: view.updatedAt,
			}));
	}
}
