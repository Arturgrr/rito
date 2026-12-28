import { documentReviewed } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { DocumentRepository } from "../../repositories/document-repository.ts";
import { assertDraft, requireDocument } from "./document-rules.ts";

export class DeleteDocumentUseCase {
	readonly #db: ModuleDb;
	readonly #now: () => Date;

	constructor(deps: { db: ModuleDb; now: () => Date }) {
		this.#db = deps.db;
		this.#now = deps.now;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "document.delete");
		await this.#db.run(ctx, async ({ tx, audit, publish }) => {
			const documents = new DocumentRepository(tx);
			await documents.lock(id);
			assertDraft(await requireDocument(ctx, tx, id));
			await documents.markDeleted(id, this.#now());
			await publish(documentReviewed, { documentId: id, outcome: "deleted" });
			await audit({
				action: "document.deleted",
				entityType: "document",
				entityId: id,
				summary: "Rascunho de documento excluído.",
			});
		});
	}
}
