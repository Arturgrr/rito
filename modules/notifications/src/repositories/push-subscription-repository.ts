import type { Transaction } from "@rito/db";
import { and, count, desc, eq, inArray, ne, type SQL } from "drizzle-orm";
import { pushSubscriptions } from "../database/schema/index.ts";

export type PushSubscriptionRecord = typeof pushSubscriptions.$inferSelect;
export type NewPushSubscription = typeof pushSubscriptions.$inferInsert;

export class PushSubscriptionRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async listByUser(userId: string): Promise<PushSubscriptionRecord[]> {
		return this.#tx
			.select()
			.from(pushSubscriptions)
			.where(eq(pushSubscriptions.userId, userId))
			.orderBy(desc(pushSubscriptions.id));
	}

	/** Aparelhos da pessoa, sem contar o deste endereço. */
	async countOthers(userId: string, endpoint: string): Promise<number> {
		const [devices] = await this.#tx
			.select({ total: count() })
			.from(pushSubscriptions)
			.where(
				and(
					eq(pushSubscriptions.userId, userId),
					ne(pushSubscriptions.endpoint, endpoint),
				),
			);
		return devices?.total ?? 0;
	}

	async findUsersWithDevice(userIds: readonly string[]): Promise<Set<string>> {
		const rows = await this.#tx
			.selectDistinct({ userId: pushSubscriptions.userId })
			.from(pushSubscriptions)
			.where(inArray(pushSubscriptions.userId, [...userIds]));
		return new Set(rows.map((row) => row.userId));
	}

	/** O mesmo endereço passa para a pessoa e as chaves novas. */
	async save(subscription: NewPushSubscription): Promise<void> {
		const { userId, p256dh, auth } = subscription;
		await this.#tx
			.insert(pushSubscriptions)
			.values(subscription)
			.onConflictDoUpdate({
				target: [pushSubscriptions.tenantId, pushSubscriptions.endpoint],
				set: { p256dh, auth, userId, updatedAt: new Date() },
			});
	}

	/** Diz se havia o que apagar. */
	async removeById(userId: string, id: string): Promise<boolean> {
		return this.#remove(userId, eq(pushSubscriptions.id, id));
	}

	/** Diz se havia o que apagar. */
	async removeByEndpoint(userId: string, endpoint: string): Promise<boolean> {
		return this.#remove(userId, eq(pushSubscriptions.endpoint, endpoint));
	}

	async removeAll(ids: readonly string[]): Promise<void> {
		await this.#tx
			.delete(pushSubscriptions)
			.where(inArray(pushSubscriptions.id, [...ids]));
	}

	async #remove(userId: string, which: SQL): Promise<boolean> {
		const removed = await this.#tx
			.delete(pushSubscriptions)
			.where(and(which, eq(pushSubscriptions.userId, userId)))
			.returning({ id: pushSubscriptions.id });
		return removed.length > 0;
	}
}
