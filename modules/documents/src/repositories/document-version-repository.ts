import type { Transaction } from "@rito/db";
import { and, asc, desc, eq } from "drizzle-orm";
import { documentVersions } from "../database/schema/index.ts";

export type DocumentVersionRecord = typeof documentVersions.$inferSelect;
export type NewDocumentVersion = typeof documentVersions.$inferInsert;
export type HiddenByVersion = Pick<
	DocumentVersionRecord,
	"number" | "authorKind" | "hidden"
>;

/** Só acrescenta e lê: um gatilho do banco recusa alterar ou apagar versão. */
export class DocumentVersionRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async find(
		documentId: string,
		number: number,
	): Promise<DocumentVersionRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(documentVersions)
			.where(
				and(
					eq(documentVersions.documentId, documentId),
					eq(documentVersions.number, number),
				),
			);
		return row;
	}

	/** Da mais nova para a mais antiga. */
	async list(documentId: string): Promise<DocumentVersionRecord[]> {
		return this.#tx
			.select()
			.from(documentVersions)
			.where(eq(documentVersions.documentId, documentId))
			.orderBy(desc(documentVersions.number));
	}

	/** Os valores ocultos de cada versão, da mais antiga para a mais nova, sem o texto. */
	async listHidden(documentId: string): Promise<HiddenByVersion[]> {
		return this.#tx
			.select({
				number: documentVersions.number,
				authorKind: documentVersions.authorKind,
				hidden: documentVersions.hidden,
			})
			.from(documentVersions)
			.where(eq(documentVersions.documentId, documentId))
			.orderBy(asc(documentVersions.number));
	}

	async create(version: NewDocumentVersion): Promise<DocumentVersionRecord> {
		const [row] = await this.#tx
			.insert(documentVersions)
			.values(version)
			.returning();
		if (!row) throw new Error("version insert failed");
		return row;
	}
}
