import { idColumn, tenantIdColumn, timestamps } from "@rito/db";
import { index, text, unique, uuid } from "drizzle-orm/pg-core";
import { notificationsSchema } from "./base.ts";

export const pushSubscriptions = notificationsSchema.table(
	"push_subscriptions",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		userId: uuid("user_id").notNull(),
		endpoint: text("endpoint").notNull(),
		p256dh: text("p256dh").notNull(),
		auth: text("auth").notNull(),
		...timestamps(),
	},
	(table) => [
		unique("push_subscriptions_endpoint_uq").on(table.tenantId, table.endpoint),
		index("push_subscriptions_user_idx").on(table.tenantId, table.userId),
	],
);
