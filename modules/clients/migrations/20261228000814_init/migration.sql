CREATE SCHEMA "clients";
--> statement-breakpoint
CREATE TABLE "clients"."client_contacts" (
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
CREATE TABLE "clients"."clients" (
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
CREATE TABLE "clients"."inbox" (
	"tenant_id" uuid NOT NULL,
	"event_id" uuid,
	"handler" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_pkey" PRIMARY KEY("event_id","handler")
);
--> statement-breakpoint
CREATE TABLE "clients"."outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "client_contacts_client_idx" ON "clients"."client_contacts" ("tenant_id","client_id");--> statement-breakpoint
CREATE INDEX "clients_tenant_name_idx" ON "clients"."clients" ("tenant_id","search_name");--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "clients"."outbox" ("id") WHERE "dispatched_at" is null;--> statement-breakpoint
ALTER TABLE "clients"."client_contacts" ADD CONSTRAINT "client_contacts_client_fk" FOREIGN KEY ("tenant_id","client_id") REFERENCES "clients"."clients"("tenant_id","id");