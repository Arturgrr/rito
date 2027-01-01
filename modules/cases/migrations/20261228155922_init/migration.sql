CREATE SCHEMA "cases";
--> statement-breakpoint
CREATE TABLE "cases"."inbox" (
	"tenant_id" uuid NOT NULL,
	"event_id" uuid,
	"handler" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_pkey" PRIMARY KEY("event_id","handler")
);
--> statement-breakpoint
CREATE TABLE "cases"."outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "cases"."case_clients" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "case_clients_uq" UNIQUE("tenant_id","case_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "cases"."cases" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"search_text" text NOT NULL,
	"area" text NOT NULL,
	"status" text NOT NULL,
	"opposing_party" text,
	"description" text,
	"urgency_notes" text,
	"agent_access" text DEFAULT 'default' NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cases_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "cases"."movements" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"proceeding_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"code" integer,
	"title" text NOT NULL,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "movements_origin_uq" UNIQUE("tenant_id","proceeding_id","source","external_id")
);
--> statement-breakpoint
CREATE TABLE "cases"."notes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"author_kind" text NOT NULL,
	"author_user_id" uuid NOT NULL,
	"agent_client_id" text,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cases"."proceedings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"cnj_number" text NOT NULL,
	"court_code" text NOT NULL,
	"instance" text,
	"proceeding_class" text,
	"court_unit" text,
	"sealed" boolean DEFAULT false NOT NULL,
	"monitored" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proceedings_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "proceedings_tenant_cnj_uq" UNIQUE("tenant_id","cnj_number")
);
--> statement-breakpoint
CREATE TABLE "cases"."client_contacts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"name" text NOT NULL,
	"relationship" text,
	"phone" text,
	"email" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cases"."clients" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"search_name" text NOT NULL,
	"document" text,
	"identity_card" text,
	"nationality" text,
	"marital_status" text,
	"occupation" text,
	"email" text,
	"phone" text,
	"address" text,
	"notes" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clients_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "clients_tenant_document_uq" UNIQUE("tenant_id","document")
);
--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "cases"."outbox" ("id") WHERE "dispatched_at" is null;--> statement-breakpoint
CREATE INDEX "case_clients_client_idx" ON "cases"."case_clients" ("tenant_id","client_id");--> statement-breakpoint
CREATE INDEX "cases_tenant_updated_idx" ON "cases"."cases" ("tenant_id","updated_at");--> statement-breakpoint
CREATE INDEX "movements_recent_idx" ON "cases"."movements" ("tenant_id","proceeding_id","occurred_at");--> statement-breakpoint
CREATE INDEX "notes_case_idx" ON "cases"."notes" ("tenant_id","case_id","created_at");--> statement-breakpoint
CREATE INDEX "proceedings_case_idx" ON "cases"."proceedings" ("tenant_id","case_id");--> statement-breakpoint
CREATE INDEX "client_contacts_client_idx" ON "cases"."client_contacts" ("tenant_id","client_id");--> statement-breakpoint
CREATE INDEX "clients_tenant_name_idx" ON "cases"."clients" ("tenant_id","search_name");--> statement-breakpoint
ALTER TABLE "cases"."case_clients" ADD CONSTRAINT "case_clients_case_fk" FOREIGN KEY ("tenant_id","case_id") REFERENCES "cases"."cases"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "cases"."movements" ADD CONSTRAINT "movements_proceeding_fk" FOREIGN KEY ("tenant_id","proceeding_id") REFERENCES "cases"."proceedings"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "cases"."notes" ADD CONSTRAINT "notes_case_fk" FOREIGN KEY ("tenant_id","case_id") REFERENCES "cases"."cases"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "cases"."proceedings" ADD CONSTRAINT "proceedings_case_fk" FOREIGN KEY ("tenant_id","case_id") REFERENCES "cases"."cases"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "cases"."client_contacts" ADD CONSTRAINT "client_contacts_client_fk" FOREIGN KEY ("tenant_id","client_id") REFERENCES "cases"."clients"("tenant_id","id");