CREATE SCHEMA "courts";
--> statement-breakpoint
CREATE TABLE "courts"."datajud_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"proceeding_id" uuid NOT NULL,
	"cnj_number" text NOT NULL,
	"court_code" text NOT NULL,
	"found" boolean NOT NULL,
	"class_name" text,
	"court" text,
	"secrecy_level" integer,
	"source_updated_at" timestamp with time zone,
	"movement_count" integer NOT NULL,
	"latest_movement_at" timestamp with time zone,
	"checked_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "datajud_snapshots_proceeding_uq" UNIQUE("tenant_id","proceeding_id")
);
--> statement-breakpoint
CREATE TABLE "courts"."inbox" (
	"tenant_id" uuid NOT NULL,
	"event_id" uuid,
	"handler" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_pkey" PRIMARY KEY("event_id","handler")
);
--> statement-breakpoint
CREATE TABLE "courts"."notice_communications" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"notice_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"certificate_hash" text,
	"number" bigint,
	"link" text,
	"recipients" jsonb NOT NULL,
	"lawyers" jsonb NOT NULL,
	"raw_hash" text NOT NULL,
	"cancelled" boolean NOT NULL,
	"cancelled_on" date,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notice_communications_external_uq" UNIQUE("tenant_id","source","external_id")
);
--> statement-breakpoint
CREATE TABLE "courts"."notice_history" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"notice_id" uuid NOT NULL,
	"action" text NOT NULL,
	"user_id" uuid,
	"note" text,
	"previous" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "courts"."notices" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"origin" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"court_code" text NOT NULL,
	"cnj_number" text,
	"raw_number" text,
	"proceeding_id" uuid,
	"case_id" uuid,
	"linked_by" uuid,
	"available_on" date NOT NULL,
	"published_on" date NOT NULL,
	"date_warnings" text[] NOT NULL,
	"kind" text NOT NULL,
	"document_type" text,
	"class_name" text,
	"medium" text,
	"court" text,
	"text" text NOT NULL,
	"link" text,
	"content_hash" text NOT NULL,
	"secret" boolean NOT NULL,
	"seal_reported_at" timestamp with time zone,
	"republication_of" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"announced_at" timestamp with time zone,
	"handled_at" timestamp with time zone,
	"handled_by" uuid,
	"handled_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notices_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "courts"."outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "courts"."source_alerts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"source" text NOT NULL,
	"cause" text NOT NULL,
	"since" timestamp with time zone NOT NULL,
	"affected" integer NOT NULL,
	"notified_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_alerts_cause_uq" UNIQUE("tenant_id","source","cause")
);
--> statement-breakpoint
CREATE TABLE "courts"."sync_cursors" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"source" text NOT NULL,
	"target_kind" text NOT NULL,
	"target_key" text NOT NULL,
	"lawyer_name" text,
	"proceeding_id" uuid,
	"court_code" text,
	"active" boolean NOT NULL,
	"active_since" timestamp with time zone NOT NULL,
	"covered_from" date,
	"covered_through" date,
	"last_attempt_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"failing_since" timestamp with time zone,
	"failures" integer DEFAULT 0 NOT NULL,
	"outage" boolean DEFAULT false NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_cursors_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "sync_cursors_target_uq" UNIQUE("tenant_id","source","target_kind","target_key")
);
--> statement-breakpoint
CREATE TABLE "courts"."sync_problems" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"source" text NOT NULL,
	"kind" text NOT NULL,
	"external_key" text NOT NULL,
	"reason" text NOT NULL,
	"raw" text NOT NULL,
	"found_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_problems_key_uq" UNIQUE("tenant_id","source","kind","external_key")
);
--> statement-breakpoint
CREATE TABLE "courts"."sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"cursor_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"outcome" text NOT NULL,
	"added" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "notice_communications_notice_idx" ON "courts"."notice_communications" ("tenant_id","notice_id");--> statement-breakpoint
CREATE INDEX "notice_history_notice_idx" ON "courts"."notice_history" ("tenant_id","notice_id");--> statement-breakpoint
CREATE INDEX "notices_available_idx" ON "courts"."notices" ("tenant_id","available_on" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notices_unhandled_idx" ON "courts"."notices" ("tenant_id","available_on") WHERE "handled_at" is null;--> statement-breakpoint
CREATE INDEX "notices_cnj_idx" ON "courts"."notices" ("tenant_id","cnj_number");--> statement-breakpoint
CREATE INDEX "notices_case_idx" ON "courts"."notices" ("tenant_id","case_id");--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "courts"."outbox" ("id") WHERE "dispatched_at" is null;--> statement-breakpoint
CREATE INDEX "sync_runs_cursor_idx" ON "courts"."sync_runs" ("tenant_id","cursor_id","started_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "courts"."notice_communications" ADD CONSTRAINT "notice_communications_notice_fk" FOREIGN KEY ("tenant_id","notice_id") REFERENCES "courts"."notices"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "courts"."notice_history" ADD CONSTRAINT "notice_history_notice_fk" FOREIGN KEY ("tenant_id","notice_id") REFERENCES "courts"."notices"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "courts"."notices" ADD CONSTRAINT "notices_republication_of_fk" FOREIGN KEY ("tenant_id","republication_of") REFERENCES "courts"."notices"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "courts"."sync_runs" ADD CONSTRAINT "sync_runs_cursor_fk" FOREIGN KEY ("tenant_id","cursor_id") REFERENCES "courts"."sync_cursors"("tenant_id","id");