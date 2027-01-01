import type { Transaction } from "@rito/db";
import { documentFilings } from "../database/schema/index.ts";

export type NewDocumentFiling = typeof documentFilings.$inferInsert;

export class DocumentFilingRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** Um protocolo por documento: gravar de novo corrige data, número e quem anotou. */
	async save(filing: NewDocumentFiling, at: Date): Promise<void> {
		const { filedOn, protocolNumber, recordedByUserId } = filing;
		await this.#tx
			.insert(documentFilings)
			.values(filing)
			.onConflictDoUpdate({
				target: [documentFilings.tenantId, documentFilings.documentId],
				set: { filedOn, protocolNumber, recordedByUserId, updatedAt: at },
			});
	}
}
