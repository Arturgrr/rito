import type { Transaction } from "@rito/db";
import { inArray } from "drizzle-orm";
import {
	PREFERENCE_CATEGORIES,
	type PreferenceCategory,
	preferences,
} from "../database/schema/index.ts";

export { PREFERENCE_CATEGORIES, type PreferenceCategory };
export type PreferenceRecord = typeof preferences.$inferSelect;
export type NewPreference = typeof preferences.$inferInsert;

export class PreferenceRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async findByUsers(userIds: readonly string[]): Promise<PreferenceRecord[]> {
		return this.#tx
			.select()
			.from(preferences)
			.where(inArray(preferences.userId, [...userIds]));
	}

	async save(preference: NewPreference): Promise<void> {
		const { inApp, email, push } = preference;
		await this.#tx
			.insert(preferences)
			.values(preference)
			.onConflictDoUpdate({
				target: [
					preferences.tenantId,
					preferences.userId,
					preferences.category,
				],
				set: { inApp, email, push, updatedAt: new Date() },
			});
	}
}
