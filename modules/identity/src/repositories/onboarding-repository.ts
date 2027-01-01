import type { Transaction } from "@rito/db";
import { asc, eq } from "drizzle-orm";
import { onboardingProgress } from "../database/schema/index.ts";

export { onboardingSteps } from "../database/schema/index.ts";

export type OnboardingStep = (typeof onboardingProgress.$inferSelect)["step"];

export class OnboardingRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async listSteps(userId: string): Promise<OnboardingStep[]> {
		const rows = await this.#tx
			.select({ step: onboardingProgress.step })
			.from(onboardingProgress)
			.where(eq(onboardingProgress.userId, userId))
			.orderBy(asc(onboardingProgress.id));
		return rows.map(({ step }) => step);
	}

	/** Marcar de novo não muda nada. */
	async add(data: typeof onboardingProgress.$inferInsert): Promise<void> {
		await this.#tx
			.insert(onboardingProgress)
			.values(data)
			.onConflictDoNothing();
	}
}
