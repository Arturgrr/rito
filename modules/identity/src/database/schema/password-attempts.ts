import { index, integer, text, timestamp } from "drizzle-orm/pg-core";
import { identitySchema } from "./auth.ts";

/** Senhas erradas por endereço de internet. Vem antes do login, então não tem escritório. */
export const passwordAttempts = identitySchema.table(
	"password_attempts",
	{
		address: text("address").primaryKey(),
		failures: integer("failures").notNull(),
		lastAt: timestamp("last_at", { withTimezone: true }).notNull(),
	},
	(table) => [index("password_attempts_last_at_idx").on(table.lastAt)],
);
