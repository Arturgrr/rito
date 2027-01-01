create schema "sample";
--> statement-breakpoint
create table "sample"."outbox" (id uuid primary key default uuidv7(), tenant_id uuid not null, name text not null, payload jsonb not null, actor jsonb not null, occurred_at timestamptz not null default now(), dispatched_at timestamptz);
--> statement-breakpoint
create table "sample"."inbox" (tenant_id uuid not null, event_id uuid not null, handler text not null, processed_at timestamptz not null default now(), primary key (event_id, handler));
--> statement-breakpoint
create table "sample"."things" (id uuid primary key default uuidv7(), tenant_id uuid not null, title text not null);
--> statement-breakpoint
create table "sample"."notes" (id uuid primary key default uuidv7(), tenant_id uuid not null, body text not null);
