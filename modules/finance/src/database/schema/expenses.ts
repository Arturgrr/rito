import { idColumn, instant, tenantIdColumn, timestamps } from "@rito/db";
import { sql } from "drizzle-orm";
import { boolean, check, date, index, text, uuid } from "drizzle-orm/pg-core";
import { cents, financeSchema } from "./base.ts";

export const expenses = financeSchema.table(
	"expenses",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		clientId: uuid("client_id"),
		caseId: uuid("case_id"),
		description: text("description").notNull(),
		amountCents: cents("amount_cents").notNull(),
		spentOn: date("spent_on").notNull(),
		/** O cliente deve devolver este valor ao escritório. */
		reimbursable: boolean("reimbursable").notNull(),
		cancelledAt: instant("cancelled_at"),
		cancelReason: text("cancel_reason"),
		...timestamps(),
	},
	(table) => [
		index("expenses_spent_idx").on(table.tenantId, table.spentOn),
		check("expenses_amount_ck", sql`${table.amountCents} > 0`),
		check(
			"expenses_reimbursable_ck",
			sql`not ${table.reimbursable} or ${table.clientId} is not null`,
		),
	],
);
