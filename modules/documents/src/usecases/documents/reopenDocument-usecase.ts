import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { DocumentApprovalRepository } from "../../repositories/document-approval-repository.ts";
import { DocumentRepository } from "../../repositories/document-repository.ts";
import { requireDocument } from "./document-rules.ts";

/** Volta a rascunho para corrigir antes do protocolo. A aprovação anterior fica no histórico. */
export class ReopenDocumentUseCase {
	readonly #db: ModuleDb;
	readonly #now: () => Date;

	constructor(deps: { db: ModuleDb; now: () => Date }) {
		this.#db = deps.db;
		this.#now = deps.now;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "document.reopen");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, async ({ tx, audit }) => {
			await new DocumentRepository(tx).lock(id);
			const document = await requireDocument(ctx, tx, id);
			if (document.status !== "approved" || !document.approvalId) {
				throw new AppError(
					"conflict",
					"Só um documento aprovado e ainda não protocolado pode ser reaberto.",
				);
			}
			await new DocumentApprovalRepository(tx).revoke(document.approvalId, {
				at: this.#now(),
				byUserId: userId,
			});
			await audit({
				action: "document.reopened",
				entityType: "document",
				entityId: id,
				summary: "Aprovação desfeita: o documento voltou a rascunho.",
			});
		});
	}
}
