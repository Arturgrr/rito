import type { RequestContext } from "@rito/module-kit";
import { type ReadingDeps, readVersion } from "./document-reading.ts";

/** Documento com o texto da versão pedida ou, sem `version`, da última. */
export class GetDocumentUseCase {
	readonly #deps: ReadingDeps;

	constructor(deps: ReadingDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, version?: number) {
		const found = await readVersion(this.#deps, ctx, id, version);
		return {
			document: found.document.view,
			version: found.version,
			content: found.content,
		};
	}
}
