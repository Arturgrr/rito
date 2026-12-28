import type { Transaction } from "@rito/db";
import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import {
	type AutomaticSource,
	type ProblemKind,
	syncProblems,
} from "../database/schema/index.ts";

export type { ProblemKind } from "../database/schema/index.ts";
export type SyncProblemRecord = typeof syncProblems.$inferSelect;
type NewSyncProblem = typeof syncProblems.$inferInsert;

export class SyncProblemRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** As mais novas primeiro. */
	listOpen(): Promise<SyncProblemRecord[]> {
		return this.#tx
			.select()
			.from(syncProblems)
			.where(isNull(syncProblems.resolvedAt))
			.orderBy(desc(syncProblems.foundAt));
	}

	async isOpen(
		source: AutomaticSource,
		kind: ProblemKind,
		externalKey: string,
	): Promise<boolean> {
		const rows = await this.#tx
			.select({ id: syncProblems.id })
			.from(syncProblems)
			.where(
				and(
					ofKind(source, kind, [externalKey]),
					isNull(syncProblems.resolvedAt),
				),
			);
		return rows.length > 0;
	}

	/** Grava ou atualiza. O que uma pessoa já conferiu só reabre se o conteúdo mudou. */
	async save(
		problem: Omit<NewSyncProblem, "id" | "resolvedAt" | "resolvedBy">,
	): Promise<void> {
		await this.#tx
			.insert(syncProblems)
			.values(problem)
			.onConflictDoUpdate({
				target: [
					syncProblems.tenantId,
					syncProblems.source,
					syncProblems.kind,
					syncProblems.externalKey,
				],
				set: {
					raw: problem.raw,
					reason: problem.reason,
					foundAt: sql`case when ${syncProblems.resolvedAt} is null then ${syncProblems.foundAt} else excluded.found_at end`,
					resolvedAt: null,
					resolvedBy: null,
				},
				setWhere: or(
					ne(syncProblems.raw, problem.raw),
					isNull(syncProblems.resolvedBy),
				),
			});
	}

	/** Uma pessoa conferiu. Só vale para a que ainda está aberta. */
	async resolve(
		id: string,
		resolution: { at: Date; userId: string },
	): Promise<SyncProblemRecord | undefined> {
		const [row] = await this.#tx
			.update(syncProblems)
			.set({ resolvedAt: resolution.at, resolvedBy: resolution.userId })
			.where(and(eq(syncProblems.id, id), isNull(syncProblems.resolvedAt)))
			.returning();
		return row;
	}

	/** Encerra sem pessoa: o motivo acabou. */
	async close(
		source: AutomaticSource,
		kind: ProblemKind,
		externalKeys: readonly string[],
		at: Date,
	): Promise<void> {
		await this.#tx
			.update(syncProblems)
			.set({ resolvedAt: at })
			.where(
				and(
					ofKind(source, kind, externalKeys),
					isNull(syncProblems.resolvedAt),
				),
			);
	}

	async delete(
		source: AutomaticSource,
		kind: ProblemKind,
		externalKeys: readonly string[],
	): Promise<void> {
		await this.#tx
			.delete(syncProblems)
			.where(ofKind(source, kind, externalKeys));
	}
}

const ofKind = (
	source: AutomaticSource,
	kind: ProblemKind,
	externalKeys: readonly string[],
) =>
	and(
		eq(syncProblems.source, source),
		eq(syncProblems.kind, kind),
		inArray(syncProblems.externalKey, [...externalKeys]),
	);
