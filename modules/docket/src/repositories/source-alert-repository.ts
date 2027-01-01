import type { Transaction } from "@rito/db";
import { and, eq } from "drizzle-orm";
import {
	type AlertCause,
	type AutomaticSource,
	sourceAlerts,
} from "../database/schema/index.ts";

export type { AlertCause } from "../database/schema/index.ts";
export type SourceAlertRecord = typeof sourceAlerts.$inferSelect;

export class SourceAlertRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** Trava os avisos da fonte até o fim da transação. */
	lockBySource(source: AutomaticSource): Promise<SourceAlertRecord[]> {
		return this.#tx
			.select()
			.from(sourceAlerts)
			.where(eq(sourceAlerts.source, source))
			.for("update");
	}

	async deleteBySource(source: AutomaticSource): Promise<void> {
		await this.#tx.delete(sourceAlerts).where(eq(sourceAlerts.source, source));
	}

	/** Um registro por fonte e motivo. */
	async save(
		alert: Pick<SourceAlertRecord, "tenantId" | "source" | "cause">,
		values: Pick<
			SourceAlertRecord,
			"since" | "endedAt" | "affected" | "notifiedAt"
		>,
	): Promise<void> {
		await this.#tx
			.insert(sourceAlerts)
			.values({ ...values, ...alert })
			.onConflictDoUpdate({
				target: [
					sourceAlerts.tenantId,
					sourceAlerts.source,
					sourceAlerts.cause,
				],
				set: values,
			});
	}

	async markEnded(id: string, at: Date): Promise<void> {
		await this.#tx
			.update(sourceAlerts)
			.set({ endedAt: at })
			.where(eq(sourceAlerts.id, id));
	}

	async markNotified(
		source: AutomaticSource,
		cause: AlertCause,
		at: Date,
	): Promise<void> {
		await this.#tx
			.update(sourceAlerts)
			.set({ notifiedAt: at })
			.where(
				and(eq(sourceAlerts.source, source), eq(sourceAlerts.cause, cause)),
			);
	}
}
