import { assertHuman, type RequestContext } from "@rito/module-kit";
import {
	type FieldDeps,
	type ReadingDeps,
	readFilledVersion,
} from "./document-reading.ts";
import { renderHtml } from "./render-html.ts";

export class PreviewDocumentUseCase {
	readonly #deps: ReadingDeps & FieldDeps;

	constructor(deps: ReadingDeps & FieldDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, version?: number) {
		assertHuman(ctx, "document.preview");
		const ready = await readFilledVersion(this.#deps, ctx, id, version);
		return {
			version: ready.version.number,
			approved: ready.approved,
			html: renderHtml(ready.content, ready.values),
			missingFields: ready.missing,
		};
	}
}
