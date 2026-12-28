import type { Transaction } from "@rito/db";
import { and, asc, desc, eq, inArray, isNotNull, lte, or } from "drizzle-orm";
import {
	DELIVERY_STATUS,
	deliveries,
	notifications,
} from "../database/schema/index.ts";

export { DELIVERY_STATUS };
export type DeliveryRecord = typeof deliveries.$inferSelect;
export type NewDelivery = typeof deliveries.$inferInsert;

export class DeliveryRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** `title` é nulo no resumo da manhã, que não tem aviso. */
	async listForUser(
		userId: string,
		filter: { failedOnly: boolean },
		page: { page: number; pageSize: number },
	): Promise<{
		rows: { delivery: DeliveryRecord; title: string | null }[];
		total: number;
	}> {
		const where = and(
			eq(deliveries.userId, userId),
			filter.failedOnly ? eq(deliveries.status, "failed") : undefined,
		);
		const rows = await this.#tx
			.select({ delivery: deliveries, title: notifications.title })
			.from(deliveries)
			.leftJoin(notifications, eq(notifications.id, deliveries.notificationId))
			.where(where)
			.orderBy(desc(deliveries.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: await this.#tx.$count(deliveries, where) };
	}

	async create(queue: NewDelivery[]): Promise<void> {
		await this.#tx.insert(deliveries).values(queue);
	}

	/** Pula o resumo que a pessoa já tem naquele dia. */
	async createMissing(queue: NewDelivery[]): Promise<void> {
		await this.#tx.insert(deliveries).values(queue).onConflictDoNothing();
	}

	/** Desiste do que ainda ia sair destes avisos. */
	async cancelWaiting(notificationIds: readonly string[]): Promise<void> {
		await this.#tx
			.update(deliveries)
			.set({ status: "cancelled", nextAttemptAt: null })
			.where(
				and(
					inArray(deliveries.notificationId, [...notificationIds]),
					inArray(deliveries.status, ["pending", "failed"]),
					// Falha definitiva continua visível como falha.
					isNotNull(deliveries.nextAttemptAt),
				),
			);
	}

	/** O que está na hora em `at` ou foi abandonado no meio. Trava as linhas e pula as de outro processo. */
	async lockDue(input: {
		at: Date;
		abandonedAt: Date;
		limit: number;
	}): Promise<DeliveryRecord[]> {
		return this.#tx
			.select()
			.from(deliveries)
			.where(
				or(
					and(
						inArray(deliveries.status, ["pending", "failed"]),
						lte(deliveries.nextAttemptAt, input.at),
					),
					and(
						eq(deliveries.status, "sending"),
						lte(deliveries.claimedAt, input.abandonedAt),
					),
				),
			)
			.orderBy(asc(deliveries.id))
			.limit(input.limit)
			.for("update", { skipLocked: true });
	}

	/** Encerra sem nova tentativa. */
	async giveUp(
		ids: readonly string[],
		status: "failed" | "cancelled",
	): Promise<void> {
		await this.#tx
			.update(deliveries)
			.set({ status, nextAttemptAt: null })
			.where(inArray(deliveries.id, [...ids]));
	}

	async startSending(
		id: string,
		attempt: { claimedAt: Date; batchId: string; attempts: number },
	): Promise<DeliveryRecord | undefined> {
		const [row] = await this.#tx
			.update(deliveries)
			.set({ status: "sending", ...attempt })
			.where(eq(deliveries.id, id))
			.returning();
		return row;
	}

	/** Só muda o que ainda está saindo. */
	async finishSending(
		id: string,
		result: Pick<
			NewDelivery,
			"status" | "nextAttemptAt" | "lastError" | "sentAt"
		>,
	): Promise<void> {
		await this.#tx
			.update(deliveries)
			.set(result)
			.where(and(eq(deliveries.id, id), eq(deliveries.status, "sending")));
	}
}
