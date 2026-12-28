ALTER TABLE "deadlines"."deadlines" ADD COLUMN "secret" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "deadlines"."notice_states" ADD COLUMN "linked_by_person" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "deadlines"."notice_states" ADD COLUMN "secret" boolean;