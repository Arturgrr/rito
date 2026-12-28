import { assertHuman, type RequestContext } from "@rito/module-kit";
import { normalizeContent } from "./content.ts";
import { type FieldDeps, fillFields } from "./document-reading.ts";
import { linksOf } from "./document-rules.ts";
import type { DocumentLinks } from "./links.ts";
import { renderHtml } from "./render-html.ts";

/** Para texto que ainda não foi salvo e para conferir um modelo. Não grava nada. */
export class PreviewDocumentTextUseCase {
	readonly #deps: FieldDeps;

	constructor(deps: FieldDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		data: Partial<DocumentLinks> & { content: string },
	) {
		assertHuman(ctx, "document.preview");
		const content = normalizeContent(data.content);
		const { values, missing } = await fillFields(
			this.#deps,
			ctx,
			{ ...linksOf(data), createdByUserId: ctx.actor.userId },
			content,
		);
		return { html: renderHtml(content, values), missingFields: missing };
	}
}
