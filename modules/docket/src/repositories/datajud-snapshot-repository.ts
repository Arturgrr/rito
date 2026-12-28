import type { Transaction } from "@rito/db";
import { eq } from "drizzle-orm";
import { datajudSnapshots } from "../database/schema/index.ts";

export type DatajudSnapshotRecord = typeof datajudSnapshots.$inferSelect;
type NewDatajudSnapshot = typeof datajudSnapshots.$inferInsert;

/** Última consulta de cada processo ao DataJud. */
export class DatajudSnapshotRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	listAll(): Promise<DatajudSnapshotRecord[]> {
		return this.#tx.select().from(datajudSnapshots);
	}

	async findByProceeding(
		proceedingId: string,
	): Promise<DatajudSnapshotRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(datajudSnapshots)
			.where(eq(datajudSnapshots.proceedingId, proceedingId));
		return row;
	}

	async save(
		owner: { tenantId: string; proceedingId: string },
		values: Omit<
			NewDatajudSnapshot,
			"id" | "tenantId" | "proceedingId" | "createdAt" | "updatedAt"
		>,
	): Promise<void> {
		await this.#tx
			.insert(datajudSnapshots)
			.values({ ...values, ...owner })
			.onConflictDoUpdate({
				target: [datajudSnapshots.tenantId, datajudSnapshots.proceedingId],
				set: values,
			});
	}
}
