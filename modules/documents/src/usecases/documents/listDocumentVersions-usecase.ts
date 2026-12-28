import type { RequestContext } from "@rito/module-kit";
import { DocumentVersionRepository } from "../../repositories/document-version-repository.ts";
import { loadDocument, type ReadingDeps } from "./document-reading.ts";
import { toVersionView, type VersionView } from "./document-views.ts";

export class ListDocumentVersionsUseCase {
	readonly #deps: ReadingDeps;

	constructor(deps: ReadingDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string): Promise<VersionView[]> {
		const { hidden } = await loadDocument(this.#deps, ctx, id);
		const rows = await this.#deps.db.run(ctx, ({ tx }) =>
			new DocumentVersionRepository(tx).list(id),
		);
		return rows.map((row) => toVersionView(ctx, row, hidden));
	}
}
