import type { Transaction } from "@rito/db";
import { type CivilDate, OFFICE_TIME_ZONE } from "@rito/module-kit";
import { and, count, desc, eq, type SQL, sql } from "drizzle-orm";
import { auditEntries } from "../database/schema/index.ts";

export type AuditEntryRecord = typeof auditEntries.$inferSelect;
export type NewAuditEntry = typeof auditEntries.$inferInsert;

export interface AuditFilter {
	/** Dias civis no fuso do escritório, os dois incluídos. */
	from?: CivilDate;
	to?: CivilDate;
	actorKind?: AuditEntryRecord["actorKind"];
	actorUserId?: string;
	module?: string;
	entityType?: string;
	entityId?: string;
}

/** O banco recusa alterar ou apagar a trilha. */
export class AuditEntryRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** Entrada com id já gravado não entra de novo. */
	async add(entry: NewAuditEntry): Promise<void> {
		await this.#tx.insert(auditEntries).values(entry).onConflictDoNothing();
	}

	async list(
		filter: AuditFilter,
		page: { page: number; pageSize: number },
	): Promise<{ rows: AuditEntryRecord[]; total: number }> {
		const where = and(
			filter.from
				? sql`${auditEntries.occurredAt} >= ${startOfDay(filter.from)}`
				: undefined,
			filter.to
				? sql`${auditEntries.occurredAt} < ${startOfDay(filter.to, 1)}`
				: undefined,
			filter.actorKind
				? eq(auditEntries.actorKind, filter.actorKind)
				: undefined,
			filter.actorUserId
				? eq(auditEntries.actorUserId, filter.actorUserId)
				: undefined,
			filter.module ? eq(auditEntries.module, filter.module) : undefined,
			filter.entityType
				? eq(auditEntries.entityType, filter.entityType)
				: undefined,
			filter.entityId ? eq(auditEntries.entityId, filter.entityId) : undefined,
		);
		const [counted] = await this.#tx
			.select({ total: count() })
			.from(auditEntries)
			.where(where);
		const rows = await this.#tx
			.select()
			.from(auditEntries)
			.where(where)
			.orderBy(desc(auditEntries.occurredAt), desc(auditEntries.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: counted?.total ?? 0 };
	}
}

/** O PostgreSQL faz a conta do fuso, então o dia começa à meia-noite de São Paulo e não em UTC. */
function startOfDay(date: CivilDate, plusDays = 0): SQL {
	return sql`((${date}::date + ${plusDays}::int)::timestamp at time zone ${OFFICE_TIME_ZONE})`;
}
