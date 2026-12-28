CREATE SCHEMA "documents";
--> statement-breakpoint
CREATE TABLE "documents"."document_approvals" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"field_values" jsonb NOT NULL,
	"approved_by_user_id" uuid NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_approvals_document_id_uq" UNIQUE("tenant_id","document_id","id")
);
--> statement-breakpoint
CREATE TABLE "documents"."document_filings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"approval_id" uuid NOT NULL,
	"filed_on" date NOT NULL,
	"protocol_number" text NOT NULL,
	"recorded_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_filings_document_uq" UNIQUE("tenant_id","document_id")
);
--> statement-breakpoint
CREATE TABLE "documents"."document_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"content" text NOT NULL,
	"hidden" jsonb NOT NULL,
	"note" text,
	"author_kind" text NOT NULL,
	"author_user_id" uuid NOT NULL,
	"agent_client_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_versions_number_uq" UNIQUE("tenant_id","document_id","number"),
	CONSTRAINT "document_versions_document_id_uq" UNIQUE("tenant_id","document_id","id"),
	CONSTRAINT "document_versions_number_ck" CHECK ("number" > 0)
);
--> statement-breakpoint
CREATE TABLE "documents"."documents" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"agent_title" text NOT NULL,
	"kind" text NOT NULL,
	"case_id" uuid,
	"client_id" uuid,
	"proceeding_id" uuid,
	"oab_registration_id" uuid,
	"template_id" uuid,
	"created_by_kind" text NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documents_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "documents"."files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"case_id" uuid,
	"client_id" uuid,
	"name" text NOT NULL,
	"media_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"uploaded_by_user_id" uuid NOT NULL,
	"stored_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"deleted_by_user_id" uuid,
	"purged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "files_tenant_storage_key_uq" UNIQUE("tenant_id","storage_key"),
	CONSTRAINT "files_link_ck" CHECK ("case_id" is not null or "client_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "documents"."inbox" (
	"tenant_id" uuid NOT NULL,
	"event_id" uuid,
	"handler" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_pkey" PRIMARY KEY("event_id","handler")
);
--> statement-breakpoint
CREATE TABLE "documents"."outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"actor" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "documents"."templates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"content" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "document_approvals_active_uq" ON "documents"."document_approvals" ("tenant_id","document_id") WHERE "revoked_at" is null;--> statement-breakpoint
CREATE INDEX "documents_case_idx" ON "documents"."documents" ("tenant_id","case_id");--> statement-breakpoint
CREATE INDEX "documents_client_idx" ON "documents"."documents" ("tenant_id","client_id");--> statement-breakpoint
CREATE INDEX "files_case_idx" ON "documents"."files" ("tenant_id","case_id");--> statement-breakpoint
CREATE INDEX "files_client_idx" ON "documents"."files" ("tenant_id","client_id");--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "documents"."outbox" ("id") WHERE "dispatched_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "templates_tenant_name_uq" ON "documents"."templates" ("tenant_id",lower("name")) WHERE "archived_at" is null;--> statement-breakpoint
ALTER TABLE "documents"."document_approvals" ADD CONSTRAINT "document_approvals_version_fk" FOREIGN KEY ("tenant_id","document_id","version_id") REFERENCES "documents"."document_versions"("tenant_id","document_id","id");--> statement-breakpoint
ALTER TABLE "documents"."document_filings" ADD CONSTRAINT "document_filings_approval_fk" FOREIGN KEY ("tenant_id","document_id","approval_id") REFERENCES "documents"."document_approvals"("tenant_id","document_id","id");--> statement-breakpoint
ALTER TABLE "documents"."document_versions" ADD CONSTRAINT "document_versions_document_fk" FOREIGN KEY ("tenant_id","document_id") REFERENCES "documents"."documents"("tenant_id","id");--> statement-breakpoint
CREATE FUNCTION "documents"."refuse_version_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'Versão de documento é imutável (% recusado)', TG_OP;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "document_versions_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "documents"."document_versions"
	FOR EACH STATEMENT EXECUTE FUNCTION "documents"."refuse_version_change"();
--> statement-breakpoint
CREATE FUNCTION "documents"."refuse_version_after_approval"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF EXISTS (
		SELECT 1 FROM "documents"."document_approvals" a
		 WHERE a."tenant_id" = NEW."tenant_id" AND a."document_id" = NEW."document_id" AND a."revoked_at" IS NULL
	) THEN
		RAISE EXCEPTION 'Documento aprovado não recebe versão nova';
	END IF;
	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "document_versions_frozen" BEFORE INSERT ON "documents"."document_versions"
	FOR EACH ROW EXECUTE FUNCTION "documents"."refuse_version_after_approval"();
