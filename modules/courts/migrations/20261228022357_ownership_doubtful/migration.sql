ALTER TABLE "courts"."notices" ADD COLUMN "ownership_doubtful" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "courts"."sync_cursors" DROP COLUMN "skipped";