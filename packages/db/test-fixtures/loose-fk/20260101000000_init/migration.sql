create schema "sample";
--> statement-breakpoint
create table "sample"."outbox" (id uuid primary key default uuidv7(), tenant_id uuid not null, name text not null, payload jsonb not null, actor jsonb not null, occurred_at timestamptz not null default now(), dispatched_at timestamptz);
--> statement-breakpoint
create table "sample"."inbox" (tenant_id uuid not null, event_id uuid not null, handler text not null, processed_at timestamptz not null default now(), primary key (event_id, handler));
--> statement-breakpoint
create table "sample"."a" (id uuid primary key, tenant_id uuid not null);
--> statement-breakpoint
create table "sample"."b" (id uuid primary key, tenant_id uuid not null, a_id uuid references "sample"."a"(id));
