CREATE SCHEMA "deadlines";
--> statement-breakpoint
CREATE TABLE "deadlines"."court_closures" (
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
CREATE TABLE "deadlines"."deadline_history" (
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
CREATE TABLE "deadlines"."deadlines" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"notes" text,
	"status" text NOT NULL,
	"due_on" date NOT NULL,
	"computed_due_on" date,
	"calculation" jsonb,
	"warnings" jsonb NOT NULL,
	"excerpt" text,
	"case_id" uuid,
	"cnj_number" text,
	"notice_id" uuid,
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
CREATE TABLE "deadlines"."inbox" (
	"tenant_id" uuid NOT NULL,
	"event_id" uuid,
	"handler" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_pkey" PRIMARY KEY("event_id","handler")
);
--> statement-breakpoint
CREATE TABLE "deadlines"."outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "deadlines"."tasks" (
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
CREATE INDEX "court_closures_court_idx" ON "deadlines"."court_closures" ("tenant_id","court_code");--> statement-breakpoint
CREATE INDEX "deadline_history_deadline_idx" ON "deadlines"."deadline_history" ("tenant_id","deadline_id");--> statement-breakpoint
CREATE INDEX "deadlines_due_idx" ON "deadlines"."deadlines" ("tenant_id","status","due_on");--> statement-breakpoint
CREATE INDEX "deadlines_case_idx" ON "deadlines"."deadlines" ("tenant_id","case_id");--> statement-breakpoint
CREATE INDEX "deadlines_notice_idx" ON "deadlines"."deadlines" ("tenant_id","notice_id");--> statement-breakpoint
CREATE INDEX "deadlines_unlinked_cnj_idx" ON "deadlines"."deadlines" ("tenant_id","cnj_number") WHERE "case_id" is null;--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "deadlines"."outbox" ("id") WHERE "dispatched_at" is null;--> statement-breakpoint
CREATE INDEX "tasks_due_idx" ON "deadlines"."tasks" ("tenant_id","status","due_on");--> statement-breakpoint
CREATE INDEX "tasks_case_idx" ON "deadlines"."tasks" ("tenant_id","case_id");--> statement-breakpoint
ALTER TABLE "deadlines"."deadline_history" ADD CONSTRAINT "deadline_history_KzlW9PcIUpY8_fkey" FOREIGN KEY ("tenant_id","deadline_id") REFERENCES "deadlines"."deadlines"("tenant_id","id");--> statement-breakpoint
ALTER TABLE "deadlines"."tasks" ADD CONSTRAINT "tasks_tenant_id_deadline_id_deadlines_tenant_id_id_fkey" FOREIGN KEY ("tenant_id","deadline_id") REFERENCES "deadlines"."deadlines"("tenant_id","id");