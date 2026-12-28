import type { AppointmentSummary } from "@rito/contracts";
import {
	idColumn,
	instant,
	messagingTables,
	moduleRole,
	tenantIdColumn,
	timestamps,
} from "@rito/db";
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	foreignKey,
	index,
	pgPolicy,
	pgRole,
	pgSchema,
	text,
	unique,
	uuid,
} from "drizzle-orm/pg-core";

export const agendaSchema = pgSchema("agenda");
export const { outbox, inbox } = messagingTables(agendaSchema);

export const appointments = agendaSchema.table(
	"appointments",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		title: text("title").notNull(),
		kind: text("kind").$type<AppointmentSummary["kind"]>().notNull(),
		status: text("status").$type<AppointmentSummary["status"]>().notNull(),
		startsAt: instant("starts_at").notNull(),
		/** Fim exclusivo. No dia inteiro, é a meia-noite (São Paulo) do dia seguinte ao último. */
		endsAt: instant("ends_at").notNull(),
		allDay: boolean("all_day").notNull(),
		location: text("location"),
		videoUrl: text("video_url"),
		/** Caso no módulo `cases`, conferido pelo contrato. */
		caseId: uuid("case_id"),
		notes: text("notes"),
		createdByUserId: uuid("created_by_user_id"),
		/** Preenchido quando um agente de IA propôs. */
		proposedByClientId: text("proposed_by_client_id"),
		...timestamps(),
	},
	(table) => [
		unique("appointments_tenant_id_uq").on(table.tenantId, table.id),
		index("appointments_period_idx").on(table.tenantId, table.startsAt),
		check("appointments_period_ck", sql`${table.endsAt} > ${table.startsAt}`),
		check(
			"appointments_status_ck",
			sql`${table.status} in ('proposed', 'scheduled', 'done', 'cancelled')`,
		),
		// A regra geral deixa o agente inserir nesta tabela; esta limita a inserção a propostas.
		pgPolicy("agent_only_proposes", {
			as: "restrictive",
			for: "insert",
			to: pgRole(moduleRole("agenda")).existing(),
			withCheck: sql`coalesce(current_setting('app.actor_kind', true), '') in ('user', 'system') or (status = 'proposed' and proposed_by_client_id is not null)`,
		}),
	],
);

export const changeAction = [
	"confirmed",
	"discarded",
	"rescheduled",
	"edited",
	"cancelled",
	"done",
] as const;

/** Histórico do compromisso depois de criado. */
export const appointmentChanges = agendaSchema.table(
	"appointment_changes",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		appointmentId: uuid("appointment_id").notNull(),
		action: text("action", { enum: changeAction }).notNull(),
		userId: uuid("user_id").notNull(),
		reason: text("reason"),
		/** Só em `rescheduled`: o horário que valia antes. */
		previousStartsAt: instant("previous_starts_at"),
		previousEndsAt: instant("previous_ends_at"),
		...timestamps(),
	},
	(table) => [
		foreignKey({
			name: "appointment_changes_appointment_fk",
			columns: [table.tenantId, table.appointmentId],
			foreignColumns: [appointments.tenantId, appointments.id],
		}),
		index("appointment_changes_appointment_idx").on(
			table.tenantId,
			table.appointmentId,
		),
	],
);
