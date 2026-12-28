import { assertHuman, type RequestContext } from "@rito/module-kit";
import {
	type DocumentKind,
	DocumentRepository,
} from "../../repositories/document-repository.ts";
import { loadDocument, type ReadingDeps } from "./document-reading.ts";
import {
	assertDraft,
	linksOf,
	requireDocument,
	staleDocument,
} from "./document-rules.ts";
import { assertLinks, type DocumentLinks } from "./links.ts";
import { maskInline } from "./personal-data.ts";

/** Título, tipo e vínculos. Aprovado, não muda mais. */
export class UpdateDocumentUseCase {
	readonly #deps: ReadingDeps;

	constructor(deps: ReadingDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: Partial<DocumentLinks> & {
			revision: number;
			title?: string;
			kind?: DocumentKind;
		},
	) {
		assertHuman(ctx, "document.update");
		const { revision, ...changes } = data;
		const current = await loadDocument(this.#deps, ctx, id);
		await assertLinks(
			this.#deps.contracts,
			ctx,
			{ ...linksOf(current), ...changes },
			current,
		);
		await this.#deps.db.run(ctx, async ({ tx, audit }) => {
			const documents = new DocumentRepository(tx);
			await documents.lock(id);
			const document = await requireDocument(ctx, tx, id);
			assertDraft(document);
			const updated = await documents.updateDetails(
				id,
				// `current.revision` também: os vínculos foram conferidos contra aquela leitura.
				{ informed: revision, checked: current.revision },
				{
					...changes,
					...(changes.title
						? { agentTitle: maskInline(changes.title, document.hidden) }
						: {}),
				},
			);
			if (!updated) throw staleDocument();
			await audit({
				action: "document.updated",
				entityType: "document",
				entityId: id,
				summary: "Dados do documento alterados.",
			});
		});
	}
}
