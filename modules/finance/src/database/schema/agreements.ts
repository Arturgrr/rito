import { idColumn, tenantIdColumn, timestamps } from "@rito/db";
import { sql } from "drizzle-orm";
import {
	check,
	date,
	index,
	integer,
	text,
	unique,
	uuid,
} from "drizzle-orm/pg-core";
import { cents, financeSchema } from "./base.ts";

export const feeKinds = [
	"fixed",
	"installments",
	"success_fee",
	"monthly",
] as const;

export const agreements = financeSchema.table(
	"agreements",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		/** Cliente e caso são de outros módulos, conferidos pelo contrato. */
		clientId: uuid("client_id").notNull(),
		caseId: uuid("case_id"),
		kind: text("kind", { enum: feeKinds }).notNull(),
		description: text("description").notNull(),
		notes: text("notes"),
		status: text("status", { enum: ["active", "closed"] })
			.notNull()
			.default("active"),
		/** Total em `fixed` e `installments`; valor de cada mês em `monthly`. */
		amountCents: cents("amount_cents"),
		/** Pontos-base: 30% é 3000. */
		successFeeBps: integer("success_fee_bps"),
		firstDueOn: date("first_due_on"),
		endsOn: date("ends_on"),
		...timestamps(),
	},
	(table) => [
		unique("agreements_tenant_id_uq").on(table.tenantId, table.id),
		index("agreements_client_idx").on(table.tenantId, table.clientId),
		check(
			"agreements_terms_ck",
			sql`case when ${table.kind} = 'success_fee'
				then ${table.amountCents} is null and coalesce(${table.successFeeBps}, 0) between 1 and 10000
				else coalesce(${table.amountCents}, 0) > 0 and ${table.successFeeBps} is null and ${table.firstDueOn} is not null end`,
		),
	],
);
