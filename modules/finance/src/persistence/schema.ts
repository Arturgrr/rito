import {
	idColumn,
	instant,
	messagingTables,
	tenantIdColumn,
	timestamps,
} from "@rito/db";
import { sql } from "drizzle-orm";
import {
	bigint,
	boolean,
	check,
	date,
	foreignKey,
	index,
	integer,
	pgSchema,
	text,
	unique,
	uuid,
} from "drizzle-orm/pg-core";

export const financeSchema = pgSchema("finance");
export const { outbox, inbox } = messagingTables(financeSchema);

/** Dinheiro é inteiro em centavos, do banco à tela. */
const cents = (name: string) => bigint(name, { mode: "number" });

export const feeKinds = [
	"fixed",
	"installments",
	"success_fee",
	"monthly",
] as const;
export const paymentMethods = [
	"pix",
	"transfer",
	"boleto",
	"card",
	"cash",
	"other",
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

/** Envios já gravados, para o reenvio do mesmo formulário não duplicar dinheiro. */
export const submissions = financeSchema.table(
	"submissions",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		idempotencyKey: uuid("idempotency_key").notNull(),
		/** SHA-256 da operação e dos dados: a mesma chave com outro conteúdo é recusada. */
		fingerprint: text("fingerprint").notNull(),
		/** Id do registro criado por este envio, escolhido aqui. */
		entityId: uuid("entity_id").notNull().default(sql`uuidv7()`),
		...timestamps(),
	},
	(table) => [
		unique("submissions_key_uq").on(table.tenantId, table.idempotencyKey),
	],
);
