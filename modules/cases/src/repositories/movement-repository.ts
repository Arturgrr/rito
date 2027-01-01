import type { Transaction } from "@rito/db";
import { desc, eq, inArray } from "drizzle-orm";
import { movements, proceedings } from "../database/schema/index.ts";

export type MovementRecord = typeof movements.$inferSelect;
export type NewMovement = typeof movements.$inferInsert;

/** Cada linha usa 9 parâmetros e o PostgreSQL aceita 65.535 por comando. */
const INSERT_BATCH = 1000;

/** Não sabe quem pode ver o caso: confira o caso ou o processo antes de ler. */
export class MovementRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async findByIds(ids: readonly string[]): Promise<MovementRecord[]> {
		return this.#tx
			.select()
			.from(movements)
			.where(inArray(movements.id, [...ids]));
	}

	async listByProceeding(
		proceedingId: string,
		page: { page: number; pageSize: number },
	): Promise<{ rows: MovementRecord[]; total: number }> {
		const rows = await this.#tx
			.select()
			.from(movements)
			.where(eq(movements.proceedingId, proceedingId))
			.orderBy(desc(movements.occurredAt), desc(movements.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: await this.countByProceeding(proceedingId) };
	}

	async countByProceeding(proceedingId: string): Promise<number> {
		return this.#tx.$count(movements, eq(movements.proceedingId, proceedingId));
	}

	async listByCase(
		caseId: string,
		limit: number,
	): Promise<{ movement: MovementRecord; cnjNumber: string }[]> {
		return this.#tx
			.select({ movement: movements, cnjNumber: proceedings.cnjNumber })
			.from(movements)
			.innerJoin(proceedings, eq(proceedings.id, movements.proceedingId))
			.where(eq(proceedings.caseId, caseId))
			.orderBy(desc(movements.occurredAt), desc(movements.id))
			.limit(limit);
	}

	/** Devolve só os que ainda não estavam gravados. */
	async addNew(
		items: readonly NewMovement[],
	): Promise<Pick<MovementRecord, "title" | "occurredAt">[]> {
		const added: Pick<MovementRecord, "title" | "occurredAt">[] = [];
		for (let i = 0; i < items.length; i += INSERT_BATCH) {
			const rows = await this.#tx
				.insert(movements)
				.values(items.slice(i, i + INSERT_BATCH))
				.onConflictDoNothing()
				.returning({
					title: movements.title,
					occurredAt: movements.occurredAt,
				});
			added.push(...rows);
		}
		return added;
	}
}
