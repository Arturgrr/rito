CREATE TABLE "identity"."onboarding_progress" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"step" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_progress_tenant_user_step_uq" UNIQUE("tenant_id","user_id","step")
);
--> statement-breakpoint
CREATE TABLE "identity"."password_attempts" (
	"address" text PRIMARY KEY,
	"failures" integer NOT NULL,
	"last_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "password_attempts_last_at_idx" ON "identity"."password_attempts" ("last_at");