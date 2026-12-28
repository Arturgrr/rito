import { idColumn, instant, tenantIdColumn, timestamps } from "@rito/db";
import { sql } from "drizzle-orm";
import {
	check,
	date,
	foreignKey,
	index,
	integer,
	text,
	unique,
	uuid,
} from "drizzle-orm/pg-core";
import { notifications } from "./alerts.ts";
import { notificationsSchema } from "./base.ts";

export const DELIVERY_STATUS = [
	"pending",
	"sending",
	"sent",
	"failed",
	/** O assunto se resolveu, mudou ou passou antes do envio. */
	"cancelled",
] as const;

/** Um envio por e-mail ou push: de um aviso, ou do resumo de um dia. */
export const deliveries = notificationsSchema.table(
	"deliveries",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		userId: uuid("user_id").notNull(),
		channel: text("channel", { enum: ["email", "push"] }).notNull(),
		notificationId: uuid("notification_id"),
		digestOn: date("digest_on", { mode: "string" }),
		status: text("status", { enum: DELIVERY_STATUS })
			.notNull()
			.default("pending"),
		attempts: integer("attempts").notNull().default(0),
		/** `null` em `failed` quer dizer que o Rito desistiu. */
		nextAttemptAt: instant("next_attempt_at"),
		/** Avisos que saíram juntos no mesmo e-mail. */
		batchId: uuid("batch_id"),
		claimedAt: instant("claimed_at"),
		sentAt: instant("sent_at"),
		expiresAt: instant("expires_at"),
		lastError: text("last_error"),
		...timestamps(),
	},
	(table) => [
		unique("deliveries_notification_channel_uq").on(
			table.tenantId,
			table.notificationId,
			table.channel,
		),
		unique("deliveries_digest_uq").on(
			table.tenantId,
			table.userId,
			table.digestOn,
		),
		foreignKey({
			name: "deliveries_notification_fk",
			columns: [table.tenantId, table.notificationId],
			foreignColumns: [notifications.tenantId, notifications.id],
		}),
		check(
			"deliveries_content_ck",
			sql`(${table.notificationId} is null) <> (${table.digestOn} is null)`,
		),
		index("deliveries_queue_idx")
			.on(table.tenantId, table.nextAttemptAt)
			.where(sql`${table.status} in ('pending', 'failed', 'sending')`),
	],
);
