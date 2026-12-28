CREATE SCHEMA "docket";
--> statement-breakpoint
CREATE TABLE "docket"."appointment_changes" (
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
CREATE TABLE "docket"."appointments" (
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
CREATE TABLE "docket"."inbox" (
	"tenant_id" uuid NOT NULL,
	"event_id" uuid,
	"handler" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_pkey" PRIMARY KEY("event_id","handler")
);
--> statement-breakpoint
CREATE TABLE "docket"."outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "docket"."datajud_snapshots" (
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
CREATE TABLE "docket"."notice_communications" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"notice_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"found_by" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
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
CREATE TABLE "docket"."notice_history" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"notice_id" uuid NOT NULL,
	"action" text NOT NULL,
	"user_id" uuid,
	"note" text,
	"dismiss" text,
	"previous" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "docket"."notices" (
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
	"ownership_doubtful" boolean DEFAULT false NOT NULL,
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
CREATE TABLE "docket"."source_alerts" (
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
CREATE TABLE "docket"."sync_cursors" (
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
	"stuck_days" date[] DEFAULT '{}'::date[] NOT NULL,
	"stuck_tried_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"failing_since" timestamp with time zone,
	"failures" integer DEFAULT 0 NOT NULL,
	"outage" boolean DEFAULT false NOT NULL,
	"last_error" text,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_cursors_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "sync_cursors_target_uq" UNIQUE("tenant_id","source","target_kind","target_key")
);
--> statement-breakpoint
CREATE TABLE "docket"."sync_problems" (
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
CREATE TABLE "docket"."sync_runs" (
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
CREATE TABLE "docket"."court_closures" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"court_code" text NOT NULL,
	"locality" text,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"kind" text NOT NULL,
	"reason" text NOT NULL,
	"source" text,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "court_closures_period" CHECK ("ends_on" >= "starts_on" and "ends_on" - "starts_on" <= 60)
);
--> statement-breakpoint
CREATE TABLE "docket"."deadline_history" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"deadline_id" uuid NOT NULL,
	"action" text NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_user_id" uuid,
	"changes" jsonb NOT NULL,
	"reason" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "docket"."deadlines" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"title_set_by_person" boolean DEFAULT false NOT NULL,
	"notes" text,
	"status" text NOT NULL,
	"due_on" date NOT NULL,
	"date_settled" boolean DEFAULT false NOT NULL,
	"earliest_on" date GENERATED ALWAYS AS (case when "docket"."deadlines"."status" = 'proposed' and not "docket"."deadlines"."date_settled" then least("docket"."deadlines"."due_on", make_date(substr(("docket"."deadlines"."calculation" #>> '{result,dueOn}'), 1, 4)::int, substr(("docket"."deadlines"."calculation" #>> '{result,dueOn}'), 6, 2)::int, substr(("docket"."deadlines"."calculation" #>> '{result,dueOn}'), 9, 2)::int), make_date(substr(("docket"."deadlines"."calculation" #>> '{result,alternative,dueOn}'), 1, 4)::int, substr(("docket"."deadlines"."calculation" #>> '{result,alternative,dueOn}'), 6, 2)::int, substr(("docket"."deadlines"."calculation" #>> '{result,alternative,dueOn}'), 9, 2)::int)) else "docket"."deadlines"."due_on" end) STORED NOT NULL,
	"needs_reading" boolean GENERATED ALWAYS AS ("docket"."deadlines"."status" = 'proposed' and not "docket"."deadlines"."date_settled" and coalesce("docket"."deadlines"."calculation" #>> '{term,kind}' = 'provisional', false)) STORED NOT NULL,
	"computed_due_on" date,
	"calculation" jsonb,
	"warnings" jsonb NOT NULL,
	"excerpt" text,
	"case_id" uuid,
	"case_set_by_person" boolean DEFAULT false NOT NULL,
	"cnj_number" text,
	"court_code" text,
	"notice_id" uuid,
	"notice_available_on" date,
	"secret" boolean DEFAULT false NOT NULL,
	"republication_of" uuid,
	"created_by_kind" text NOT NULL,
	"created_by_user_id" uuid,
	"confirmed_at" timestamp with time zone,
	"confirmed_by_user_id" uuid,
	"closed_at" timestamp with time zone,
	"closed_by_user_id" uuid,
	"closing_note" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deadlines_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "deadlines_human_confirmation" CHECK ("status" not in ('open', 'done') or "confirmed_by_user_id" is not null),
	CONSTRAINT "deadlines_human_closing" CHECK ("status" not in ('done', 'dismissed') or "closed_by_user_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "docket"."notice_states" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"notice_id" uuid NOT NULL,
	"proposed_at" timestamp with time zone,
	"changed_at" timestamp with time zone,
	"linked_at" timestamp with time zone,
	"linked_by_person" boolean DEFAULT false NOT NULL,
	"linked_case_id" uuid,
	"secret" boolean,
	"handled_at" timestamp with time zone,
	"handled_by" jsonb,
	"handled_dismiss" text,
	CONSTRAINT "notice_states_notice_uq" UNIQUE("tenant_id","notice_id")
);
--> statement-breakpoint
CREATE TABLE "docket"."tasks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"notes" text,
	"status" text NOT NULL,
	"due_on" date,
	"case_id" uuid,
	"deadline_id" uuid,
	"created_by_kind" text NOT NULL,
	"created_by_user_id" uuid,
	"completed_at" timestamp with time zone,
	"completed_by_user_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tasks_human_completion" CHECK ("status" <> 'done' or "completed_by_user_id" is not null)
);
--> statement-breakpoint
CREATE INDEX "appointment_changes_appointment_idx" ON "docket"."appointment_changes" ("tenant_id","appointment_id");--> statement-breakpoint
CREATE INDEX "appointments_period_idx" ON "docket"."appointments" ("tenant_id","starts_at");--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "docket"."outbox" ("id") WHERE "dispatched_at" is null;--> statement-breakpoint
CREATE INDEX "notice_communications_notice_idx" ON "docket"."notice_communications" ("tenant_id","notice_id");--> statement-breakpoint
CREATE INDEX "notice_history_notice_idx" ON "docket"."notice_history" ("tenant_id","notice_id");--> statement-breakpoint
CREATE INDEX "notices_available_idx" ON "docket"."notices" ("tenant_id","available_on" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notices_unhandled_idx" ON "docket"."notices" ("tenant_id","available_on") WHERE "handled_at" is null;--> statement-breakpoint
CREATE INDEX "notices_cnj_idx" ON "docket"."notices" ("tenant_id","cnj_number");--> statement-breakpoint
CREATE INDEX "notices_case_idx" ON "docket"."notices" ("tenant_id","case_id");--> statement-breakpoint
CREATE INDEX "sync_runs_cursor_idx" ON "docket"."sync_runs" ("tenant_id","cursor_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "court_closures_court_idx" ON "docket"."court_closures" ("tenant_id","court_code");--> statement-breakpoint
CREATE INDEX "deadline_history_deadline_idx" ON "docket"."deadline_history" ("tenant_id","deadline_id");--> statement-breakpoint
CREATE INDEX "deadlines_due_idx" ON "docket"."deadlines" ("tenant_id","status","earliest_on");--> statement-breakpoint
CREATE INDEX "deadlines_case_idx" ON "docket"."deadlines" ("tenant_id","case_id");--> statement-breakpoint
CREATE INDEX "deadlines_notice_idx" ON "docket"."deadlines" ("tenant_id","notice_id");--> statement-breakpoint
CREATE INDEX "deadlines_unlinked_cnj_idx" ON "docket"."deadlines" ("tenant_id","cnj_number") WHERE "case_id" is null;--> statement-breakpoint
CREATE INDEX "tasks_due_idx" ON "docket"."tasks" ("tenant_id","status","due_on");--> statement-breakpoint
CREATE INDEX "tasks_case_idx" ON "docket"."tasks" ("tenant_id","case_id");--> statement-breakpoint
ALTER TABLE "docket"."appointment_changes" ADD CONSTRAINT "appointment_changes_appointment_fk" FOREIGN KEY ("tenant_id","appointment_id") REFERENCES "docket"."appointments"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "docket"."notice_communications" ADD CONSTRAINT "notice_communications_notice_fk" FOREIGN KEY ("tenant_id","notice_id") REFERENCES "docket"."notices"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "docket"."notice_history" ADD CONSTRAINT "notice_history_notice_fk" FOREIGN KEY ("tenant_id","notice_id") REFERENCES "docket"."notices"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "docket"."notices" ADD CONSTRAINT "notices_republication_of_fk" FOREIGN KEY ("tenant_id","republication_of") REFERENCES "docket"."notices"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "docket"."sync_runs" ADD CONSTRAINT "sync_runs_cursor_fk" FOREIGN KEY ("tenant_id","cursor_id") REFERENCES "docket"."sync_cursors"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "docket"."deadline_history" ADD CONSTRAINT "deadline_history_KzlW9PcIUpY8_fkey" FOREIGN KEY ("tenant_id","deadline_id") REFERENCES "docket"."deadlines"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "docket"."tasks" ADD CONSTRAINT "tasks_tenant_id_deadline_id_deadlines_tenant_id_id_fkey" FOREIGN KEY ("tenant_id","deadline_id") REFERENCES "docket"."deadlines"("tenant_id","id");