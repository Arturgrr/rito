import { idColumn, instant, tenantIdColumn, timestamps } from "@rito/db";
import { sql } from "drizzle-orm";
import { boolean, date, index, text, unique, uuid } from "drizzle-orm/pg-core";
import { notificationsSchema } from "./base.ts";

export const ALERT_CATEGORIES = [
	"deadline",
	"notice",
	"court_sync",
	"appointment",
	"document",
	/** Andamento novo de processo. */
	"movement",
	/** Falha dentro do próprio Rito. */
	"system",
] as const;
export type AlertCategory = (typeof ALERT_CATEGORIES)[number];

export const SUBJECT_TYPES = [
	"deadline",
	"appointment",
	"notice",
	"court_source",
	"document",
	"proceeding",
	"system",
	/** Aviso único de publicações que já chegaram antigas; o id é a primeira chegada que ele conta. */
	"old_notices",
	/** Lembrete único das publicações sem prazo claro; o estado diz quais ele lembrou. */
	"readings",
] as const;

/** Um aviso para uma pessoa. Existe mesmo com `inApp` desligado, porque o e-mail e o push partem dele. */
export const notifications = notificationsSchema.table(
	"notifications",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		userId: uuid("user_id").notNull(),
		category: text("category", { enum: ALERT_CATEGORIES }).notNull(),
		title: text("title").notNull(),
		/** Detalhe que só aparece dentro do Rito, por exemplo o nome do prazo. */
		body: text("body"),
		/** O único texto que sai por e-mail e push. Não identifica cliente, caso nem processo. */
		outsideText: text("outside_text").notNull(),
		path: text("path").notNull(),
		subjectType: text("subject_type", { enum: SUBJECT_TYPES }).notNull(),
		subjectId: text("subject_id").notNull(),
		/**
		 * Vencimento (com a data mais cedo antes, se houver duas) ou início de que o aviso fala; se mudou, o
		 * aviso não vale mais. Em publicação e documento, a hora do fato avisado.
		 */
		subjectState: text("subject_state"),
		/** O aviso é sobre algo que ainda vai acontecer: antes de enviar, confere se continua valendo. */
		needsRecheck: boolean("needs_recheck").notNull().default(false),
		dedupeKey: text("dedupe_key").notNull(),
		inApp: boolean("in_app").notNull(),
		readAt: instant("read_at"),
		...timestamps(),
	},
	(table) => [
		unique("notifications_tenant_id_uq").on(table.tenantId, table.id),
		unique("notifications_dedupe_uq").on(
			table.tenantId,
			table.userId,
			table.dedupeKey,
		),
		index("notifications_unread_idx")
			.on(table.tenantId, table.userId, table.id)
			.where(sql`${table.readAt} is null and ${table.inApp}`),
		index("notifications_subject_idx").on(
			table.tenantId,
			table.subjectType,
			table.subjectId,
		),
	],
);

/** Publicação tratada ou rascunho revisto por uma pessoa. O aviso que chegar atrasado não aparece mais. */
export const closures = notificationsSchema.table(
	"closures",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		subjectType: text("subject_type", { enum: SUBJECT_TYPES }).notNull(),
		subjectId: text("subject_id").notNull(),
		closedAt: instant("closed_at").notNull(),
		...timestamps(),
	},
	(table) => [
		unique("closures_subject_uq").on(
			table.tenantId,
			table.subjectType,
			table.subjectId,
		),
	],
);

/**
 * Publicação que chegou antiga e espera leitura, ou prazo achado numa delas e ainda não conferido. Sai daqui
 * quando uma pessoa resolve. É o que o aviso agrupado conta.
 */
export const oldArrivals = notificationsSchema.table(
	"old_arrivals",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		subjectType: text("subject_type", {
			enum: ["notice", "deadline"],
		}).notNull(),
		subjectId: uuid("subject_id").notNull(),
		availableOn: date("available_on", { mode: "string" }).notNull(),
		arrivedOn: date("arrived_on", { mode: "string" }).notNull(),
		...timestamps(),
	},
	(table) => [
		unique("old_arrivals_subject_uq").on(
			table.tenantId,
			table.subjectType,
			table.subjectId,
		),
	],
);
