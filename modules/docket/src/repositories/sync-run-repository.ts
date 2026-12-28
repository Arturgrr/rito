import type { Transaction } from "@rito/db";
import { eq, lt } from "drizzle-orm";
import { syncRuns } from "../database/schema/index.ts";

type SyncRunRecord = typeof syncRuns.$inferSelect;

export class SyncRunRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async start(values: {
		tenantId: string;
		cursorId: string;
		startedAt: Date;
	}): Promise<string> {
		const [run] = await this.#tx
			.insert(syncRuns)
			.values({ ...values, outcome: "running" })
			.returning({ id: syncRuns.id });
		if (!run) throw new Error("sync run insert returned nothing");
		return run.id;
	}

	async finish(
		id: string,
		result: Pick<SyncRunRecord, "outcome" | "error"> & {
			finishedAt: Date;
			added?: number;
		},
	): Promise<void> {
		await this.#tx.update(syncRuns).set(result).where(eq(syncRuns.id, id));
	}

	async deleteStartedBefore(limit: Date): Promise<void> {
		await this.#tx.delete(syncRuns).where(lt(syncRuns.startedAt, limit));
	}
}
