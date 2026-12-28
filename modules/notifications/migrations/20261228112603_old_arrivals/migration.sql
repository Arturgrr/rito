CREATE TABLE "notifications"."old_arrivals" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"available_on" date NOT NULL,
	"arrived_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "old_arrivals_subject_uq" UNIQUE("tenant_id","subject_type","subject_id")
);
