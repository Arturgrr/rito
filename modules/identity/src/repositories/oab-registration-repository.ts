import type { Transaction } from "@rito/db";
import { asc, eq } from "drizzle-orm";
import { oabRegistrations } from "../database/schema/index.ts";

export type OabRegistrationRecord = typeof oabRegistrations.$inferSelect;
export type NewOabRegistration = typeof oabRegistrations.$inferInsert;

export class OabRegistrationRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async list(): Promise<OabRegistrationRecord[]> {
		return this.#tx
			.select()
			.from(oabRegistrations)
			.orderBy(asc(oabRegistrations.id));
	}

	/** Devolve `undefined` se esta OAB já está cadastrada no escritório. */
	async create(
		data: NewOabRegistration,
	): Promise<OabRegistrationRecord | undefined> {
		const [row] = await this.#tx
			.insert(oabRegistrations)
			.values(data)
			.onConflictDoNothing()
			.returning();
		return row;
	}

	/** Devolve o que foi apagado, ou `undefined` se não existia. */
	async remove(id: string): Promise<OabRegistrationRecord | undefined> {
		const [row] = await this.#tx
			.delete(oabRegistrations)
			.where(eq(oabRegistrations.id, id))
			.returning();
		return row;
	}
}
