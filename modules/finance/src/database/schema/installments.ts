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
import { agreements } from "./agreements.ts";
import { cents, financeSchema } from "./base.ts";

export const installments = financeSchema.table(
	"installments",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		agreementId: uuid("agreement_id").notNull(),
		number: integer("number").notNull(),
		/** O que distingue esta parcela no contrato: `2/10`, `03/2026`, `30% de R$ 1.000,00`. */
		label: text("label"),
		amountCents: cents("amount_cents").notNull(),
		/** Soma dos pagamentos não estornados, mantida na mesma transação que eles. */
		paidCents: cents("paid_cents").notNull().default(0),
		dueOn: date("due_on").notNull(),
		/** Dia do pagamento que completou a parcela. */
		paidOn: date("paid_on"),
		cancelledAt: instant("cancelled_at"),
		cancelReason: text("cancel_reason"),
		...timestamps(),
	},
	(table) => [
		unique("installments_tenant_id_uq").on(table.tenantId, table.id),
		unique("installments_number_uq").on(
			table.tenantId,
			table.agreementId,
			table.number,
		),
		foreignKey({
			name: "installments_agreement_fk",
			columns: [table.tenantId, table.agreementId],
			foreignColumns: [agreements.tenantId, agreements.id],
		}),
		index("installments_due_idx").on(table.tenantId, table.dueOn),
		check("installments_amount_ck", sql`${table.amountCents} > 0`),
		check(
			"installments_paid_ck",
			sql`${table.paidCents} between 0 and ${table.amountCents}`,
		),
		check(
			"installments_paid_on_ck",
			sql`(${table.paidOn} is not null) = (${table.paidCents} = ${table.amountCents})`,
		),
	],
);
