import { AppError, type RequestContext } from "@rito/module-kit";
import { DocumentRepository } from "../../repositories/document-repository.ts";
import { DocumentVersionRepository } from "../../repositories/document-version-repository.ts";
import { loadDocument, type ReadingDeps } from "./document-reading.ts";
import {
	assertDraft,
	authorOf,
	requireDocument,
	staleDocument,
	versionAuthor,
} from "./document-rules.ts";
import { toVersionView, type VersionView } from "./document-views.ts";
import { maskInline } from "./personal-data.ts";
import { toStoredContent } from "./stored-content.ts";

/**
 * Todo salvamento cria uma versão. Quem salva diz de qual versão partiu; se já existe outra mais
 * nova, recusa em vez de esconder o trabalho de alguém.
 */
export class AddDocumentVersionUseCase {
	readonly #deps: ReadingDeps;

	constructor(deps: ReadingDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: { baseVersion: number; content: string; note?: string },
	): Promise<VersionView> {
		const author = authorOf(ctx);
		const seen = await loadDocument(this.#deps, ctx, id);
		return this.#deps.db.run(ctx, async ({ tx, audit }) => {
			const documents = new DocumentRepository(tx);
			await documents.lock(id);
			const document = await requireDocument(ctx, tx, id);
			assertDraft(document);
			if (document.caseId !== seen.caseId) throw staleDocument();
			const { latestVersion } = document;
			if (latestVersion.number !== data.baseVersion) {
				throw new AppError(
					"conflict",
					`Já existe a versão ${latestVersion.number}, mais nova que a sua. Abra a versão atual antes de salvar.`,
					{
						latestVersion: latestVersion.number,
						authorKind: latestVersion.authorKind,
					},
				);
			}
			const stored = toStoredContent(data.content, author.kind, document);
			const version = await new DocumentVersionRepository(tx).create({
				tenantId: ctx.tenantId,
				documentId: id,
				number: latestVersion.number + 1,
				...stored,
				note: data.note ?? null,
				...versionAuthor(author),
			});
			const hidden = new Map([
				...document.hidden,
				...Object.entries(stored.hidden),
			]);
			const agentTitle = maskInline(document.title, hidden);
			// Título que o próprio agente escreveu: mascarar agora confirmaria um número que ele chutou.
			if (
				author.kind === "user" &&
				document.createdByKind === "user" &&
				agentTitle !== document.agentTitle
			) {
				await documents.updateAgentTitle(id, agentTitle);
			}
			await audit({
				action: "document.version_added",
				entityType: "document",
				entityId: id,
				summary: `Versão ${version.number} ${author.kind === "agent" ? "escrita por agente de IA" : "salva"}.`,
			});
			return toVersionView(ctx, version, hidden);
		});
	}
}
