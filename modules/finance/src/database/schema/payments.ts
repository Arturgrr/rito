import { idColumn, instant, tenantIdColumn, timestamps } from "@rito/db";
import { sql } from "drizzle-orm";
import {
	check,
	date,
	foreignKey,
	index,
	text,
	uuid,
} from "drizzle-orm/pg-core";
import { cents, financeSchema } from "./base.ts";
import { installments } from "./installments.ts";

export const paymentMethods = [
	"pix",
	"transfer",
	"boleto",
	"card",
	"cash",
	"other",
] as const;

/** Pagamento nunca é apagado nem alterado: erro se corrige com estorno e novo lançamento. */
export const payments = financeSchema.table(
	"payments",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		installmentId: uuid("installment_id").notNull(),
		amountCents: cents("amount_cents").notNull(),
		receivedOn: date("received_on").notNull(),
		method: text("method", { enum: paymentMethods }).notNull(),
		notes: text("notes"),
		createdByUserId: uuid("created_by_user_id").notNull(),
		reversedAt: instant("reversed_at"),
		reversedByUserId: uuid("reversed_by_user_id"),
		reversalReason: text("reversal_reason"),
		...timestamps(),
	},
	(table) => [
		foreignKey({
			name: "payments_installment_fk",
			columns: [table.tenantId, table.installmentId],
			foreignColumns: [installments.tenantId, installments.id],
		}),
		index("payments_installment_idx").on(table.tenantId, table.installmentId),
		index("payments_received_idx").on(table.tenantId, table.receivedOn),
		check("payments_amount_ck", sql`${table.amountCents} > 0`),
	],
);
