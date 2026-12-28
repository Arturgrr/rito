import { assertHuman, type RequestContext } from "@rito/module-kit";
import {
	type FieldDeps,
	type ReadingDeps,
	readFilledVersion,
} from "./document-reading.ts";
import { renderDocx } from "./render-docx.ts";

export class DownloadDocumentDocxUseCase {
	readonly #deps: ReadingDeps & FieldDeps;

	constructor(deps: ReadingDeps & FieldDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, version?: number) {
		assertHuman(ctx, "document.export");
		const ready = await readFilledVersion(this.#deps, ctx, id, version);
		return {
			fileName: `${ready.document.title.replace(/[\\/]+/g, "-")}${ready.approved ? "" : " (rascunho)"}.docx`,
			data: await renderDocx({
				title: ready.document.title,
				content: ready.content,
				values: ready.values,
				draft: !ready.approved,
			}),
		};
	}
}
