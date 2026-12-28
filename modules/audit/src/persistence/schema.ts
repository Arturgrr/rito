import {
	idColumn,
	instant,
	messagingTables,
	tenantIdColumn,
	timestamps,
} from "@rito/db";
import { sql } from "drizzle-orm";
import { check, index, pgSchema, text, uuid } from "drizzle-orm/pg-core";

export const auditSchema = pgSchema("audit");
export const { outbox, inbox } = messagingTables(auditSchema);

/**
 * Só aceita INSERT. Um gatilho escrito à mão na migração `init` recusa UPDATE, DELETE e TRUNCATE
 * de qualquer papel; o Drizzle não sabe gerar gatilho, então preserve-o se refizer a migração.
 */
export const entries = auditSchema.table(
	"entries",
	{
		/** O mesmo id do evento de origem: entregar duas vezes não duplica a trilha. */
		id: idColumn(),
		tenantId: tenantIdColumn(),
		occurredAt: instant("occurred_at").notNull(),
		module: text("module").notNull(),
		action: text("action").notNull(),
		entityType: text("entity_type").notNull(),
		entityId: text("entity_id"),
		summary: text("summary").notNull(),
		requestId: text("request_id").notNull(),
		actorKind: text("actor_kind", {
			enum: ["user", "agent", "system"],
		}).notNull(),
		/** Nas ações de agente, a pessoa que autorizou o agente. */
		actorUserId: uuid("actor_user_id"),
		agentClientId: text("agent_client_id"),
		systemJob: text("system_job"),
		...timestamps(),
	},
	(table) => [
		index("entries_period_idx").on(table.tenantId, table.occurredAt),
		index("entries_entity_idx").on(
			table.tenantId,
			table.entityType,
			table.entityId,
		),
		check(
			"entries_actor_ck",
			sql`case ${table.actorKind}
				when 'user' then ${table.actorUserId} is not null
				when 'agent' then ${table.actorUserId} is not null and ${table.agentClientId} is not null
				when 'system' then ${table.systemJob} is not null
				else false end`,
		),
	],
);
