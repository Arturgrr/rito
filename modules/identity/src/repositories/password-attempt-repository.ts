import type { Transaction } from "@rito/db";
import { eq, lt, or, sql } from "drizzle-orm";
import { passwordAttempts } from "../database/schema/index.ts";

export class PasswordAttemptRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/**
	 * Conta a tentativa num comando só, para pedidos simultâneos não passarem do limite. Devolve `false`, sem
	 * contar, se o limite já foi atingido. Tentativa anterior a `expiredBefore` não conta mais.
	 */
	async count(
		address: string,
		limit: { max: number; now: Date; expiredBefore: Date },
	): Promise<boolean> {
		const { max, now, expiredBefore } = limit;
		const expired = lt(passwordAttempts.lastAt, expiredBefore);
		const rows = await this.#tx
			.insert(passwordAttempts)
			.values({ address, failures: 1, lastAt: now })
			.onConflictDoUpdate({
				target: passwordAttempts.address,
				set: {
					failures: sql`case when ${expired} then 1 else ${passwordAttempts.failures} + 1 end`,
					lastAt: now,
				},
				setWhere: or(expired, lt(passwordAttempts.failures, max)),
			})
			.returning({ address: passwordAttempts.address });
		return rows.length > 0;
	}

	async clear(address: string): Promise<void> {
		await this.#tx
			.delete(passwordAttempts)
			.where(eq(passwordAttempts.address, address));
	}

	async removeOlderThan(moment: Date): Promise<void> {
		await this.#tx
			.delete(passwordAttempts)
			.where(lt(passwordAttempts.lastAt, moment));
	}
}
