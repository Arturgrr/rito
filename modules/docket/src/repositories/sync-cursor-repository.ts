import type { Transaction } from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import { and, asc, eq, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { syncCursors } from "../database/schema/index.ts";

export {
	type AutomaticSource,
	automaticSource,
} from "../database/schema/index.ts";
export type SyncCursorRecord = typeof syncCursors.$inferSelect;
export type NewSyncCursor = typeof syncCursors.$inferInsert;

/** Quem pode ser consultado agora: em uso, fora de outra consulta e na hora. */
export interface ClaimFilter {
	now: Date;
	/** Preenchido, vale no lugar do horário marcado: basta a última consulta ter começado até aqui. */
	attemptedUntil: Date | null;
}

export class SyncCursorRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	listAll(): Promise<SyncCursorRecord[]> {
		return this.#tx.select().from(syncCursors);
	}

	listActive(): Promise<SyncCursorRecord[]> {
		return this.#tx
			.select()
			.from(syncCursors)
			.where(eq(syncCursors.active, true));
	}

	listClaimable(claim: ClaimFilter): Promise<SyncCursorRecord[]> {
		return (
			this.#tx
				.select()
				.from(syncCursors)
				.where(claimable(claim))
				// Quem espera há mais tempo vai primeiro: alvo que sempre falha não toma a vez dos outros. No empate,
				// "oab" vem antes de "proceeding": é a consulta que pega processo ainda não cadastrado.
				.orderBy(
					sql`${syncCursors.lastAttemptAt} asc nulls first`,
					asc(syncCursors.targetKind),
					asc(syncCursors.nextAttemptAt),
				)
		);
	}

	/** Trava o alvo, se ele ainda pode ser consultado. */
	async lockClaimable(
		id: string,
		claim: ClaimFilter,
	): Promise<SyncCursorRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(syncCursors)
			.where(and(eq(syncCursors.id, id), claimable(claim)))
			.for("update");
		return row;
	}

	/** Dias que a mesma fonte não entrega para os outros alvos em uso. */
	listStuckElsewhere(cursor: Pick<SyncCursorRecord, "id" | "source">) {
		return this.#tx
			.select({
				days: syncCursors.stuckDays,
				triedAt: syncCursors.stuckTriedAt,
			})
			.from(syncCursors)
			.where(
				and(
					eq(syncCursors.active, true),
					eq(syncCursors.source, cursor.source),
					ne(syncCursors.id, cursor.id),
					sql`${syncCursors.stuckDays} <> '{}'`,
				),
			);
	}

	/** Não faz nada se outra rotina já criou o mesmo alvo. */
	async create(values: NewSyncCursor): Promise<void> {
		await this.#tx.insert(syncCursors).values(values).onConflictDoNothing();
	}

	async update(
		id: string,
		changes: Partial<Omit<NewSyncCursor, "id" | "tenantId">>,
	): Promise<void> {
		await this.#tx
			.update(syncCursors)
			.set(changes)
			.where(eq(syncCursors.id, id));
	}

	async deactivate(ids: readonly string[]): Promise<void> {
		await this.#tx
			.update(syncCursors)
			.set({ active: false })
			.where(inArray(syncCursors.id, [...ids]));
	}

	/** Encerra a consulta que leu tudo. */
	async recordSuccess(
		id: string,
		result: { startedAt: Date; nextAttemptAt: Date },
	): Promise<void> {
		await this.update(id, {
			lastSuccessAt: result.startedAt,
			failingSince: null,
			lastError: null,
			failures: 0,
			outage: false,
			leaseUntil: null,
			nextAttemptAt: result.nextAttemptAt,
		});
	}

	/** Encerra a consulta que leu tudo, menos uns dias. */
	async recordIncomplete(
		id: string,
		result: { startedAt: Date; nextAttemptAt: Date; error: string },
	): Promise<void> {
		await this.#tx
			.update(syncCursors)
			.set({
				failingSince: failingSince(result.startedAt),
				lastError: result.error,
				failures: 0,
				outage: false,
				leaseUntil: null,
				nextAttemptAt: result.nextAttemptAt,
			})
			.where(eq(syncCursors.id, id));
	}

	async recordFailure(
		id: string,
		result: {
			startedAt: Date;
			nextAttemptAt: Date;
			error: string;
			outage: boolean;
		},
	): Promise<void> {
		await this.#tx
			.update(syncCursors)
			.set({
				failingSince: failingSince(result.startedAt),
				failures: sql`${syncCursors.failures} + 1`,
				outage: result.outage,
				lastError: result.error,
				leaseUntil: null,
				nextAttemptAt: result.nextAttemptAt,
			})
			.where(eq(syncCursors.id, id));
	}

	/**
	 * Marca um período como lido, depois de gravado. Os dias que ficaram de fora vão na mesma gravação, para
	 * nunca haver dia pulado sem registro.
	 */
	async advance(
		id: string,
		window: { from: CivilDate; to: CivilDate },
		stuckDays: readonly CivilDate[],
	): Promise<void> {
		await this.#tx
			.update(syncCursors)
			.set({
				stuckDays: [...stuckDays],
				// `least` e `greatest` do PostgreSQL ignoram nulo.
				coveredFrom: sql`least(${syncCursors.coveredFrom}, ${window.from}::date)`,
				coveredThrough: sql`greatest(${syncCursors.coveredThrough}, ${window.to}::date)`,
			})
			.where(eq(syncCursors.id, id));
	}
}

const failingSince = (startedAt: Date) =>
	sql`coalesce(${syncCursors.failingSince}, ${startedAt.toISOString()}::timestamptz)`;

function claimable({ now, attemptedUntil }: ClaimFilter) {
	return and(
		eq(syncCursors.active, true),
		or(isNull(syncCursors.leaseUntil), lte(syncCursors.leaseUntil, now)),
		attemptedUntil
			? or(
					isNull(syncCursors.lastAttemptAt),
					lte(syncCursors.lastAttemptAt, attemptedUntil),
				)
			: lte(syncCursors.nextAttemptAt, now),
	);
}
