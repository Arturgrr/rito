CREATE SCHEMA "finance";
--> statement-breakpoint
CREATE TABLE "finance"."agreements" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"case_id" uuid,
	"kind" text NOT NULL,
	"description" text NOT NULL,
	"notes" text,
	"status" text DEFAULT 'active' NOT NULL,
	"amount_cents" bigint,
	"success_fee_bps" integer,
	"first_due_on" date,
	"ends_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agreements_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "agreements_terms_ck" CHECK (case when "kind" = 'success_fee'
				then "amount_cents" is null and coalesce("success_fee_bps", 0) between 1 and 10000
				else coalesce("amount_cents", 0) > 0 and "success_fee_bps" is null and "first_due_on" is not null end)
);
--> statement-breakpoint
CREATE TABLE "finance"."expenses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"client_id" uuid,
	"case_id" uuid,
	"description" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"spent_on" date NOT NULL,
	"reimbursable" boolean NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_amount_ck" CHECK ("amount_cents" > 0),
	CONSTRAINT "expenses_reimbursable_ck" CHECK (not "reimbursable" or "client_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "finance"."inbox" (
	"tenant_id" uuid NOT NULL,
	"event_id" uuid,
	"handler" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_pkey" PRIMARY KEY("event_id","handler")
);
--> statement-breakpoint
CREATE TABLE "finance"."installments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"label" text,
	"amount_cents" bigint NOT NULL,
	"paid_cents" bigint DEFAULT 0 NOT NULL,
	"due_on" date NOT NULL,
	"paid_on" date,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "installments_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "installments_number_uq" UNIQUE("tenant_id","agreement_id","number"),
	CONSTRAINT "installments_amount_ck" CHECK ("amount_cents" > 0),
	CONSTRAINT "installments_paid_ck" CHECK ("paid_cents" between 0 and "amount_cents"),
	CONSTRAINT "installments_paid_on_ck" CHECK (("paid_on" is not null) = ("paid_cents" = "amount_cents"))
);
--> statement-breakpoint
CREATE TABLE "finance"."outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "finance"."payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"installment_id" uuid NOT NULL,
	"amount_cents" bigint NOT NULL,
	"received_on" date NOT NULL,
	"method" text NOT NULL,
	"notes" text,
	"created_by_user_id" uuid NOT NULL,
	"reversed_at" timestamp with time zone,
	"reversed_by_user_id" uuid,
	"reversal_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_amount_ck" CHECK ("amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "finance"."submissions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"entity_id" uuid DEFAULT uuidv7() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "submissions_key_uq" UNIQUE("tenant_id","idempotency_key")
);
--> statement-breakpoint
CREATE INDEX "agreements_client_idx" ON "finance"."agreements" ("tenant_id","client_id");--> statement-breakpoint
CREATE INDEX "expenses_spent_idx" ON "finance"."expenses" ("tenant_id","spent_on");--> statement-breakpoint
CREATE INDEX "installments_due_idx" ON "finance"."installments" ("tenant_id","due_on");--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "finance"."outbox" ("id") WHERE "dispatched_at" is null;--> statement-breakpoint
CREATE INDEX "payments_installment_idx" ON "finance"."payments" ("tenant_id","installment_id");--> statement-breakpoint
CREATE INDEX "payments_received_idx" ON "finance"."payments" ("tenant_id","received_on");--> statement-breakpoint
ALTER TABLE "finance"."installments" ADD CONSTRAINT "installments_agreement_fk" FOREIGN KEY ("tenant_id","agreement_id") REFERENCES "finance"."agreements"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "finance"."payments" ADD CONSTRAINT "payments_installment_fk" FOREIGN KEY ("tenant_id","installment_id") REFERENCES "finance"."installments"("tenant_id","id");