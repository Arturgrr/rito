CREATE SCHEMA "audit";
--> statement-breakpoint
CREATE TABLE "audit"."entries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"module" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"summary" text NOT NULL,
	"request_id" text NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_user_id" uuid,
	"agent_client_id" text,
	"system_job" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entries_actor_ck" CHECK (case "actor_kind"
				when 'user' then "actor_user_id" is not null
				when 'agent' then "actor_user_id" is not null and "agent_client_id" is not null
				when 'system' then "system_job" is not null
				else false end)
);
--> statement-breakpoint
CREATE TABLE "audit"."inbox" (
	"tenant_id" uuid NOT NULL,
	"event_id" uuid,
	"handler" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_pkey" PRIMARY KEY("event_id","handler")
);
--> statement-breakpoint
CREATE TABLE "audit"."outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "entries_period_idx" ON "audit"."entries" ("tenant_id","occurred_at");--> statement-breakpoint
CREATE INDEX "entries_entity_idx" ON "audit"."entries" ("tenant_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "audit"."outbox" ("id") WHERE "dispatched_at" is null;--> statement-breakpoint
CREATE FUNCTION "audit"."refuse_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'A trilha de auditoria é imutável (% recusado)', TG_OP;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "entries_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "audit"."entries"
	FOR EACH STATEMENT EXECUTE FUNCTION "audit"."refuse_change"();
