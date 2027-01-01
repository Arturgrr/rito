import type { Transaction } from "@rito/db";
import { and, eq, gte, sql } from "drizzle-orm";
import { closures } from "../database/schema/index.ts";
import type { AlertSubject } from "./notification-repository.ts";

export type NewClosure = typeof closures.$inferInsert;

export class ClosureRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** Até o fim da transação. */
	async lockSubject({ type, id }: AlertSubject): Promise<void> {
		await this.#tx.execute(
			sql`select pg_advisory_xact_lock(hashtextextended(${`notifications.subject:${type}:${id}`}, 0))`,
		);
	}

	/** Se já havia encerramento, vale o mais recente. */
	async save(closure: NewClosure): Promise<void> {
		await this.#tx
			.insert(closures)
			.values(closure)
			.onConflictDoUpdate({
				target: [closures.tenantId, closures.subjectType, closures.subjectId],
				set: {
					closedAt: sql`greatest(${closures.closedAt}, excluded.closed_at)`,
					updatedAt: new Date(),
				},
			});
	}

	async wasClosedSince(subject: AlertSubject, at: Date): Promise<boolean> {
		const found = await this.#tx
			.select({ id: closures.id })
			.from(closures)
			.where(
				and(
					eq(closures.subjectType, subject.type),
					eq(closures.subjectId, subject.id),
					gte(closures.closedAt, at),
				),
			);
		return found.length > 0;
	}
}
