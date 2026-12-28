CREATE TABLE "deadlines"."notice_states" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"notice_id" uuid NOT NULL,
	"proposed_at" timestamp with time zone,
	"changed_at" timestamp with time zone,
	"linked_at" timestamp with time zone,
	"linked_case_id" uuid,
	CONSTRAINT "notice_states_notice_uq" UNIQUE("tenant_id","notice_id")
);
--> statement-breakpoint
ALTER TABLE "deadlines"."deadlines" DROP COLUMN "notice_changed_at";