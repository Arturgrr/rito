import type { Transaction } from "@rito/db";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { deadlineHistory } from "../database/schema/index.ts";

export type DeadlineHistoryRecord = typeof deadlineHistory.$inferSelect;
export type NewDeadlineHistory = typeof deadlineHistory.$inferInsert;

export class DeadlineHistoryRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async add(entry: NewDeadlineHistory): Promise<void> {
		await this.#tx.insert(deadlineHistory).values(entry);
	}

	/** Da mais nova para a mais antiga. */
	async listByDeadline(deadlineId: string): Promise<DeadlineHistoryRecord[]> {
		return this.#tx
			.select()
			.from(deadlineHistory)
			.where(eq(deadlineHistory.deadlineId, deadlineId))
			.orderBy(desc(deadlineHistory.occurredAt), desc(deadlineHistory.id));
	}

	/** Quais destes prazos alguém já editou. */
	async findEdited(deadlineIds: readonly string[]): Promise<Set<string>> {
		if (deadlineIds.length === 0) return new Set();
		const found = await this.#tx
			.selectDistinct({ id: deadlineHistory.deadlineId })
			.from(deadlineHistory)
			.where(
				and(
					inArray(deadlineHistory.deadlineId, [...deadlineIds]),
					eq(deadlineHistory.action, "edited"),
				),
			);
		return new Set(found.map((entry) => entry.id));
	}

	/** Em quais destes prazos uma pessoa mexeu depois do instante dado. */
	async findTouchedByPersonAfter(
		deadlineIds: readonly string[],
		instant: Date,
	): Promise<Set<string>> {
		const found = await this.#tx
			.selectDistinct({ id: deadlineHistory.deadlineId })
			.from(deadlineHistory)
			.where(
				and(
					inArray(deadlineHistory.deadlineId, [...deadlineIds]),
					eq(deadlineHistory.actorKind, "user"),
					gt(deadlineHistory.occurredAt, instant),
				),
			);
		return new Set(found.map((entry) => entry.id));
	}

	/** Alguém já editou o vencimento ou a conta deste prazo? */
	async wasDateEdited(deadlineId: string): Promise<boolean> {
		const found = await this.#tx
			.select({ id: deadlineHistory.id })
			.from(deadlineHistory)
			.where(
				and(
					eq(deadlineHistory.deadlineId, deadlineId),
					eq(deadlineHistory.action, "edited"),
					sql`(${deadlineHistory.changes} -> 'dueOn' is not null or ${deadlineHistory.changes} -> 'calculatedDueOn' is not null)`,
				),
			)
			.limit(1);
		return found.length > 0;
	}
}
