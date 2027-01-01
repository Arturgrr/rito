import type { Transaction } from "@rito/db";
import { eq } from "drizzle-orm";
import { noticeStates } from "../database/schema/index.ts";

export type NoticeStateRecord = typeof noticeStates.$inferSelect;

export class NoticeStateRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** Segura a publicação até o fim da transação e devolve o que já se sabe dela. */
	async lock(notice: {
		tenantId: string;
		noticeId: string;
	}): Promise<NoticeStateRecord> {
		await this.#tx.insert(noticeStates).values(notice).onConflictDoNothing();
		const [state] = await this.#tx
			.select()
			.from(noticeStates)
			.where(eq(noticeStates.noticeId, notice.noticeId))
			.for("update");
		if (!state) throw new Error("notice state missing");
		return state;
	}

	async update(
		id: string,
		patch: Partial<Omit<NoticeStateRecord, "id" | "tenantId" | "noticeId">>,
	): Promise<void> {
		await this.#tx
			.update(noticeStates)
			.set(patch)
			.where(eq(noticeStates.id, id));
	}
}
