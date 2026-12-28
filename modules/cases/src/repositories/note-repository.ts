import type { Transaction } from "@rito/db";
import { desc, eq, inArray } from "drizzle-orm";
import { notes } from "../database/schema/index.ts";

export type NoteRecord = typeof notes.$inferSelect;
export type NewNote = typeof notes.$inferInsert;

/** Não sabe quem pode ver o caso: confira o caso antes de ler ou anotar. */
export class NoteRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async findByIds(ids: readonly string[]): Promise<NoteRecord[]> {
		return this.#tx
			.select()
			.from(notes)
			.where(inArray(notes.id, [...ids]));
	}

	async listRecent(caseId: string, limit: number): Promise<NoteRecord[]> {
		return this.#tx
			.select()
			.from(notes)
			.where(eq(notes.caseId, caseId))
			.orderBy(desc(notes.createdAt), desc(notes.id))
			.limit(limit);
	}

	async create(data: NewNote): Promise<NoteRecord> {
		const [row] = await this.#tx.insert(notes).values(data).returning();
		if (!row) throw new Error("note insert returned nothing");
		return row;
	}
}
