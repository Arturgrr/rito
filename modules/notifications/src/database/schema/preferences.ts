import { idColumn, tenantIdColumn, timestamps } from "@rito/db";
import { boolean, text, unique, uuid } from "drizzle-orm/pg-core";
import { ALERT_CATEGORIES } from "./alerts.ts";
import { notificationsSchema } from "./base.ts";

/** `digest` é o e-mail da manhã; não gera aviso na tela. */
export const PREFERENCE_CATEGORIES = [...ALERT_CATEGORIES, "digest"] as const;
export type PreferenceCategory = (typeof PREFERENCE_CATEGORIES)[number];

export const preferences = notificationsSchema.table(
	"preferences",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		userId: uuid("user_id").notNull(),
		category: text("category", { enum: PREFERENCE_CATEGORIES }).notNull(),
		inApp: boolean("in_app").notNull(),
		email: boolean("email").notNull(),
		push: boolean("push").notNull(),
		...timestamps(),
	},
	(table) => [
		unique("preferences_user_category_uq").on(
			table.tenantId,
			table.userId,
			table.category,
		),
	],
);
