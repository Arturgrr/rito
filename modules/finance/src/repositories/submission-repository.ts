import type { Transaction } from "@rito/db";
import { eq } from "drizzle-orm";
import { submissions } from "../database/schema/index.ts";

export type SubmissionRecord = typeof submissions.$inferSelect;
export type NewSubmission = typeof submissions.$inferInsert;

export class SubmissionRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/**
	 * Devolve o id reservado para o registro, ou `undefined` se a chave já foi usada. Se outra transação
	 * está usando a mesma chave agora, espera ela terminar.
	 */
	async claim(submission: NewSubmission): Promise<string | undefined> {
		const [claimed] = await this.#tx
			.insert(submissions)
			.values(submission)
			.onConflictDoNothing({
				target: [submissions.tenantId, submissions.idempotencyKey],
			})
			.returning({ entityId: submissions.entityId });
		return claimed?.entityId;
	}

	async findByKey(
		idempotencyKey: string,
	): Promise<SubmissionRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(submissions)
			.where(eq(submissions.idempotencyKey, idempotencyKey));
		return row;
	}
}
