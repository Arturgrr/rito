import {
	idColumn,
	instant,
	messagingTables,
	tenantIdColumn,
	timestamps,
} from "@rito/db";
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	date,
	foreignKey,
	index,
	integer,
	pgSchema,
	text,
	unique,
	uuid,
} from "drizzle-orm/pg-core";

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
/** `digest` é o e-mail da manhã; não gera aviso na tela. */
export const PREFERENCE_CATEGORIES = [...ALERT_CATEGORIES, "digest"] as const;
export type PreferenceCategory = (typeof PREFERENCE_CATEGORIES)[number];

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

export const DELIVERY_STATUS = [
	"pending",
	"sending",
	"sent",
	"failed",
	/** O assunto se resolveu, mudou ou passou antes do envio. */
	"cancelled",
] as const;

export const notificationsSchema = pgSchema("notifications");

export const { outbox, inbox } = messagingTables(notificationsSchema);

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

/** Um envio por e-mail ou push: de um aviso, ou do resumo de um dia. */
export const deliveries = notificationsSchema.table(
	"deliveries",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		userId: uuid("user_id").notNull(),
		channel: text("channel", { enum: ["email", "push"] }).notNull(),
		notificationId: uuid("notification_id"),
		digestOn: date("digest_on", { mode: "string" }),
		status: text("status", { enum: DELIVERY_STATUS })
			.notNull()
			.default("pending"),
		attempts: integer("attempts").notNull().default(0),
		/** `null` em `failed` quer dizer que o Rito desistiu. */
		nextAttemptAt: instant("next_attempt_at"),
		/** Avisos que saíram juntos no mesmo e-mail. */
		batchId: uuid("batch_id"),
		claimedAt: instant("claimed_at"),
		sentAt: instant("sent_at"),
		expiresAt: instant("expires_at"),
		lastError: text("last_error"),
		...timestamps(),
	},
	(table) => [
		unique("deliveries_notification_channel_uq").on(
			table.tenantId,
			table.notificationId,
			table.channel,
		),
		unique("deliveries_digest_uq").on(
			table.tenantId,
			table.userId,
			table.digestOn,
		),
		foreignKey({
			name: "deliveries_notification_fk",
			columns: [table.tenantId, table.notificationId],
			foreignColumns: [notifications.tenantId, notifications.id],
		}),
		check(
			"deliveries_content_ck",
			sql`(${table.notificationId} is null) <> (${table.digestOn} is null)`,
		),
		index("deliveries_queue_idx")
			.on(table.tenantId, table.nextAttemptAt)
			.where(sql`${table.status} in ('pending', 'failed', 'sending')`),
	],
);

export const preferences = notificationsSchema.table(
	"preferences",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		userId: uuid("user_id").notNull(),
		category: text("category", { enum: PREFERENCE_CATEGORIES }).notNull(),
		inApp: boolean("in_app").notNull(),
		email: boolean("email").notNull(),
		push: boolean("push").notNull(),
		...timestamps(),
	},
	(table) => [
		unique("preferences_user_category_uq").on(
			table.tenantId,
			table.userId,
			table.category,
		),
	],
);

export const pushSubscriptions = notificationsSchema.table(
	"push_subscriptions",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		userId: uuid("user_id").notNull(),
		endpoint: text("endpoint").notNull(),
		p256dh: text("p256dh").notNull(),
		auth: text("auth").notNull(),
		...timestamps(),
	},
	(table) => [
		unique("push_subscriptions_endpoint_uq").on(table.tenantId, table.endpoint),
		index("push_subscriptions_user_idx").on(table.tenantId, table.userId),
	],
);
