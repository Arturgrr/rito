import { sql } from "drizzle-orm";
import {
	index,
	jsonb,
	type PgSchema,
	primaryKey,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";

export const idColumn = () => uuid("id").primaryKey().default(sql`uuidv7()`);

/** Obrigatória em toda tabela de módulo: é ela que a proteção por escritório (RLS) confere. */
export const tenantIdColumn = () => uuid("tenant_id").notNull();

export const instant = (name: string) =>
	timestamp(name, { withTimezone: true, mode: "date" });

export const timestamps = () => ({
	createdAt: instant("created_at").notNull().defaultNow(),
	updatedAt: instant("updated_at")
		.notNull()
		.defaultNow()
		.$onUpdate(() => new Date()),
});

/**
 * Caixa de saída e de entrada de eventos. Todo módulo exporta as duas em `persistence/schema.ts`:
 *
 *     export const { outbox, inbox } = messagingTables(schema);
 */
export function messagingTables(schema: PgSchema) {
	const outbox = schema.table(
		"outbox",
		{
			id: idColumn(),
			tenantId: tenantIdColumn(),
			name: text("name").notNull(),
			payload: jsonb("payload").notNull(),
			actor: jsonb("actor").notNull(),
			occurredAt: instant("occurred_at").notNull().defaultNow(),
			dispatchedAt: instant("dispatched_at"),
		},
		(table) => [
			index("outbox_pending_idx")
				.on(table.id)
				.where(sql`${table.dispatchedAt} is null`),
		],
	);
	const inbox = schema.table(
		"inbox",
		{
			tenantId: tenantIdColumn(),
			eventId: uuid("event_id").notNull(),
			handler: text("handler").notNull(),
			processedAt: instant("processed_at").notNull().defaultNow(),
		},
		(table) => [primaryKey({ columns: [table.eventId, table.handler] })],
	);
	return { outbox, inbox };
}
