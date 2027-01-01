import type { Transaction } from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import { and, count, eq, gte, max, min, sql } from "drizzle-orm";
import { oldArrivals } from "../database/schema/index.ts";

export type NewOldArrival = typeof oldArrivals.$inferInsert;
export type OldArrivalType = NewOldArrival["subjectType"];

export interface OldNotices {
	count: number;
	from: CivilDate;
	to: CivilDate;
}

const isArrival = (type: OldArrivalType, id: string) =>
	and(eq(oldArrivals.subjectType, type), eq(oldArrivals.subjectId, id));

export class OldArrivalRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** O aviso agrupado do escritório inteiro, até o fim da transação. */
	async lockGroup(tenantId: string): Promise<void> {
		await this.#tx.execute(
			sql`select pg_advisory_xact_lock(hashtextextended(${`notifications.old_notices:${tenantId}`}, 0))`,
		);
	}

	/** Devolve `undefined` se já estava na conta. */
	async add(arrival: NewOldArrival): Promise<string | undefined> {
		const [row] = await this.#tx
			.insert(oldArrivals)
			.values(arrival)
			.onConflictDoNothing()
			.returning({ id: oldArrivals.id });
		return row?.id;
	}

	/** Diz se havia o que tirar. */
	async remove(type: OldArrivalType, id: string): Promise<boolean> {
		const removed = await this.#tx
			.delete(oldArrivals)
			.where(isArrival(type, id))
			.returning({ id: oldArrivals.id });
		return removed.length > 0;
	}

	async has(type: OldArrivalType, id: string): Promise<boolean> {
		return (await this.#tx.$count(oldArrivals, isArrival(type, id))) > 0;
	}

	/** Publicações antigas que ninguém tratou ainda, a partir de uma chegada ou todas. */
	async summarizeNotices(since?: string): Promise<OldNotices | undefined> {
		const [found] = await this.#tx
			.select({
				count: count(),
				from: min(oldArrivals.availableOn),
				to: max(oldArrivals.availableOn),
			})
			.from(oldArrivals)
			.where(
				and(
					eq(oldArrivals.subjectType, "notice"),
					since ? gte(oldArrivals.id, since) : undefined,
				),
			);
		return found?.from && found.to
			? { count: found.count, from: found.from, to: found.to }
			: undefined;
	}

	/** Dia em que cada prazo de publicação antiga entrou no Rito. */
	async listDeadlineArrivals(): Promise<Map<string, CivilDate>> {
		const rows = await this.#tx
			.select({ id: oldArrivals.subjectId, arrivedOn: oldArrivals.arrivedOn })
			.from(oldArrivals)
			.where(eq(oldArrivals.subjectType, "deadline"));
		return new Map(rows.map(({ id, arrivedOn }) => [id, arrivedOn]));
	}
}
