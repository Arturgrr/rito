import { documentReviewed } from "@rito/contracts";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { DocumentApprovalRepository } from "../../repositories/document-approval-repository.ts";
import { DocumentRepository } from "../../repositories/document-repository.ts";
import {
	type FieldDeps,
	fillFields,
	loadDocument,
	type ReadingDeps,
} from "./document-reading.ts";
import {
	assertDraft,
	requireDocument,
	staleDocument,
} from "./document-rules.ts";
import { revealPersonalData } from "./personal-data.ts";

/** Congela o texto e o valor de cada campo. Recusa se algum campo ficaria em branco. */
export class ApproveDocumentUseCase {
	readonly #deps: ReadingDeps & FieldDeps;

	constructor(deps: ReadingDeps & FieldDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, version: number) {
		assertHuman(ctx, "document.approve");
		const { userId } = ctx.actor;
		const seen = await loadDocument(this.#deps, ctx, id);
		const { values, missing } = await fillFields(
			this.#deps,
			ctx,
			seen,
			revealPersonalData(seen.latestContent, seen.hidden),
		);
		await this.#deps.db.run(ctx, async ({ tx, audit, publish }) => {
			await new DocumentRepository(tx).lock(id);
			const document = await requireDocument(ctx, tx, id);
			assertDraft(document);
			if (
				document.latestVersion.number !== version ||
				seen.latestVersion.number !== version ||
				document.revision !== seen.revision
			) {
				throw staleDocument();
			}
			if (missing.length > 0) {
				throw new AppError(
					"unprocessable",
					"Faltam dados para preencher o documento.",
					{ missingFields: missing },
				);
			}
			await new DocumentApprovalRepository(tx).create({
				tenantId: ctx.tenantId,
				documentId: id,
				versionId: document.latestVersionId,
				fieldValues: values,
				approvedByUserId: userId,
			});
			await publish(documentReviewed, { documentId: id, outcome: "approved" });
			await audit({
				action: "document.approved",
				entityType: "document",
				entityId: id,
				summary: `Versão ${version} aprovada.`,
			});
		});
	}
}
