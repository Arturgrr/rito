import type { ModuleDb } from "@rito/db";
import {
	type Actor,
	assertHuman,
	assertRole,
	type auditEntryRecorded,
	type CivilDate,
	type EventEnvelope,
	OFFICE_TIME_ZONE,
	type RequestContext,
} from "@rito/module-kit";
import { and, count, desc, eq, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import { auditEntries } from "../../database/schema/index.ts";

export interface AuditFilter {
	/** Dias civis no fuso do escritório, os dois incluídos. */
	from?: CivilDate;
	to?: CivilDate;
	actorKind?: Actor["kind"];
	actorUserId?: string;
	module?: string;
	entityType?: string;
	entityId?: string;
	page: number;
	pageSize: number;
}

export function createAuditService({ db }: { db: ModuleDb }) {
	return {
		async record(
			ctx: RequestContext,
			event: EventEnvelope<z.output<(typeof auditEntryRecorded)["schema"]>>,
		): Promise<void> {
			await db.runOnce(ctx, event, "store-entry", async ({ tx }) => {
				await tx
					.insert(auditEntries)
					.values({
						...event.payload,
						...actorColumns(event.actor),
						id: event.id,
						tenantId: ctx.tenantId,
						occurredAt: new Date(event.occurredAt),
					})
					.onConflictDoNothing();
			});
		},

		async list(ctx: RequestContext, filter: AuditFilter) {
			assertHuman(ctx, "audit_entry.list");
			assertRole(ctx, ["owner", "admin"]);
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
				filter.entityId
					? eq(auditEntries.entityId, filter.entityId)
					: undefined,
			);
			const { page, pageSize } = filter;
			return db.run(ctx, async ({ tx }) => {
				const [counted] = await tx
					.select({ total: count() })
					.from(auditEntries)
					.where(where);
				const rows = await tx
					.select()
					.from(auditEntries)
					.where(where)
					.orderBy(desc(auditEntries.occurredAt), desc(auditEntries.id))
					.limit(pageSize)
					.offset((page - 1) * pageSize);
				return {
					items: rows.map((row) => ({
						...row,
						occurredAt: row.occurredAt.toISOString(),
					})),
					total: counted?.total ?? 0,
					page,
					pageSize,
				};
			});
		},
	};
}

export type AuditService = ReturnType<typeof createAuditService>;

function actorColumns(actor: Actor) {
	if (actor.kind === "system") {
		return { actorKind: actor.kind, systemJob: actor.job };
	}
	return {
		actorKind: actor.kind,
		actorUserId: actor.userId,
		agentClientId: actor.kind === "agent" ? actor.clientId : null,
	};
}

/** O PostgreSQL faz a conta do fuso, então o dia começa à meia-noite de São Paulo e não em UTC. */
function startOfDay(date: CivilDate, plusDays = 0): SQL {
	return sql`((${date}::date + ${plusDays}::int)::timestamp at time zone ${OFFICE_TIME_ZONE})`;
}
