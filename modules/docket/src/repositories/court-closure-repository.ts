import type { Transaction } from "@rito/db";
import { asc, eq } from "drizzle-orm";
import { courtClosures } from "../database/schema/index.ts";

export type CourtClosureRecord = typeof courtClosures.$inferSelect;
export type NewCourtClosure = typeof courtClosures.$inferInsert;

const LIST_LIMIT = 500;

export class CourtClosureRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async list(filter: {
		courtCode?: string | undefined;
	}): Promise<CourtClosureRecord[]> {
		return this.#tx
			.select()
			.from(courtClosures)
			.where(
				filter.courtCode
					? eq(courtClosures.courtCode, filter.courtCode)
					: undefined,
			)
			.orderBy(asc(courtClosures.startsOn), asc(courtClosures.id))
			.limit(LIST_LIMIT);
	}

	/** Feriados e suspensões do escritório para um tribunal, todos, no formato da conta. */
	async listForCalculation(courtCode: string) {
		return this.#tx
			.select({
				startsOn: courtClosures.startsOn,
				endsOn: courtClosures.endsOn,
				kind: courtClosures.kind,
				reason: courtClosures.reason,
				locality: courtClosures.locality,
			})
			.from(courtClosures)
			.where(eq(courtClosures.courtCode, courtCode))
			.orderBy(asc(courtClosures.startsOn));
	}

	async create(closure: NewCourtClosure): Promise<CourtClosureRecord> {
		const [row] = await this.#tx
			.insert(courtClosures)
			.values(closure)
			.returning();
		if (!row) throw new Error("closure insert failed");
		return row;
	}

	/** Devolve o que foi apagado, ou `undefined` se não existia. */
	async remove(id: string): Promise<CourtClosureRecord | undefined> {
		const [removed] = await this.#tx
			.delete(courtClosures)
			.where(eq(courtClosures.id, id))
			.returning();
		return removed;
	}
}
