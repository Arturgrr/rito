import type { Transaction } from "@rito/db";
import { eq } from "drizzle-orm";
import { documentApprovals } from "../database/schema/index.ts";

export type NewDocumentApproval = typeof documentApprovals.$inferInsert;

export class DocumentApprovalRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async create(approval: NewDocumentApproval): Promise<void> {
		await this.#tx.insert(documentApprovals).values(approval);
	}

	/** A linha fica como histórico de quem aprovou qual versão. */
	async revoke(
		id: string,
		revoked: { at: Date; byUserId: string },
	): Promise<void> {
		await this.#tx
			.update(documentApprovals)
			.set({ revokedAt: revoked.at, revokedByUserId: revoked.byUserId })
			.where(eq(documentApprovals.id, id));
	}
}
