CREATE SCHEMA "agenda";
--> statement-breakpoint
CREATE TABLE "agenda"."appointment_changes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"appointment_id" uuid NOT NULL,
	"action" text NOT NULL,
	"user_id" uuid NOT NULL,
	"reason" text,
	"previous_starts_at" timestamp with time zone,
	"previous_ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agenda"."appointments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"all_day" boolean NOT NULL,
	"location" text,
	"video_url" text,
	"case_id" uuid,
	"notes" text,
	"created_by_user_id" uuid,
	"proposed_by_client_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointments_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "appointments_period_ck" CHECK ("ends_at" > "starts_at"),
	CONSTRAINT "appointments_status_ck" CHECK ("status" in ('proposed', 'scheduled', 'done', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "agenda"."appointments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "agenda"."inbox" (
	"tenant_id" uuid NOT NULL,
	"event_id" uuid,
	"handler" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_pkey" PRIMARY KEY("event_id","handler")
);
--> statement-breakpoint
CREATE TABLE "agenda"."outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "appointment_changes_appointment_idx" ON "agenda"."appointment_changes" ("tenant_id","appointment_id");--> statement-breakpoint
CREATE INDEX "appointments_period_idx" ON "agenda"."appointments" ("tenant_id","starts_at");--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "agenda"."outbox" ("id") WHERE "dispatched_at" is null;--> statement-breakpoint
ALTER TABLE "agenda"."appointment_changes" ADD CONSTRAINT "appointment_changes_appointment_fk" FOREIGN KEY ("tenant_id","appointment_id") REFERENCES "agenda"."appointments"("tenant_id","id");--> statement-breakpoint
CREATE POLICY "agent_only_proposes" ON "agenda"."appointments" AS RESTRICTIVE FOR INSERT TO "rito_mod_agenda" WITH CHECK (coalesce(current_setting('app.actor_kind', true), '') in ('user', 'system') or (status = 'proposed' and proposed_by_client_id is not null));