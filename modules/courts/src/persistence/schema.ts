import {
	idColumn,
	instant,
	messagingTables,
	tenantIdColumn,
	timestamps,
} from "@rito/db";
import { sql } from "drizzle-orm";
import {
	type AnyPgColumn,
	bigint,
	boolean,
	date,
	foreignKey,
	index,
	integer,
	jsonb,
	pgSchema,
	text,
	unique,
	uuid,
} from "drizzle-orm/pg-core";

export const courtsSchema = pgSchema("courts");

export const { outbox, inbox } = messagingTables(courtsSchema);

export interface Recipient {
	name: string;
	/** Polo informado pelo tribunal: `A` ativo, `P` passivo, `T` terceiro, `D` desconhecido. */
	side: string | null;
}

export interface NoticeLawyer {
	name: string;
	oabNumber: string | null;
	oabState: string | null;
}

/** A publicação que a pessoa lê. Cópias idênticas do mesmo dia ficam numa linha só. */
export const notices = courtsSchema.table(
	"notices",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		origin: text("origin", { enum: ["djen", "manual"] }).notNull(),
		status: text("status", { enum: ["active", "cancelled"] })
			.notNull()
			.default("active"),
		courtCode: text("court_code").notNull(),
		cnjNumber: text("cnj_number"),
		/** Número como o tribunal mandou, para quando não é um CNJ válido. */
		rawNumber: text("raw_number"),
		proceedingId: uuid("proceeding_id"),
		caseId: uuid("case_id"),
		/** Pessoa que escolheu o vínculo. Preenchido, o vínculo automático não mexe mais. */
		linkedBy: uuid("linked_by"),
		availableOn: date("available_on", { mode: "string" }).notNull(),
		publishedOn: date("published_on", { mode: "string" }).notNull(),
		dateWarnings: text("date_warnings").array().notNull(),
		kind: text("kind").notNull(),
		documentType: text("document_type"),
		className: text("class_name"),
		medium: text("medium"),
		court: text("court"),
		text: text("text").notNull(),
		link: text("link"),
		contentHash: text("content_hash").notNull(),
		/** O próprio tribunal indicou segredo de justiça. */
		secret: boolean("secret").notNull(),
		/** Quando o módulo de casos soube deste segredo. Vazio, a publicação não aparece para agente. */
		sealReportedAt: instant("seal_reported_at"),
		/** Veio por OAB parecida, sem certeza de que é da advogada: ela precisa conferir. */
		ownershipDoubtful: boolean("ownership_doubtful").notNull().default(false),
		republicationOf: uuid("republication_of"),
		/** Sobe quando o tribunal muda ou cancela, para ninguém dar como tratado um texto que não leu. */
		version: integer("version").notNull().default(1),
		/** Quando `noticeReceived` saiu. Vazio só em publicação que já chegou cancelada. */
		announcedAt: instant("announced_at"),
		handledAt: instant("handled_at"),
		handledBy: uuid("handled_by"),
		handledNote: text("handled_note"),
		...timestamps(),
	},
	(table) => [
		unique("notices_tenant_id_uq").on(table.tenantId, table.id),
		foreignKey({
			name: "notices_republication_of_fk",
			columns: [table.tenantId, table.republicationOf],
			foreignColumns: [table.tenantId, table.id] as [AnyPgColumn, AnyPgColumn],
		}),
		index("notices_available_idx").on(
			table.tenantId,
			table.availableOn.desc(),
			table.id.desc(),
		),
		index("notices_unhandled_idx")
			.on(table.tenantId, table.availableOn)
			.where(sql`${table.handledAt} is null`),
		index("notices_cnj_idx").on(table.tenantId, table.cnjNumber),
		index("notices_case_idx").on(table.tenantId, table.caseId),
	],
);

/** Cada comunicação do tribunal, pelo identificador dele. É o que impede gravar ou avisar duas vezes. */
export const noticeCommunications = courtsSchema.table(
	"notice_communications",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		noticeId: uuid("notice_id").notNull(),
		source: text("source", { enum: ["djen", "manual"] }).notNull(),
		externalId: text("external_id").notNull(),
		/** Alvos (`sync_cursors`) cuja própria consulta já trouxe esta comunicação. */
		foundBy: uuid("found_by").array().notNull().default([]),
		/** Código da certidão no site do DJEN. */
		certificateHash: text("certificate_hash"),
		number: bigint("number", { mode: "number" }),
		link: text("link"),
		recipients: jsonb("recipients").$type<Recipient[]>().notNull(),
		lawyers: jsonb("lawyers").$type<NoticeLawyer[]>().notNull(),
		/** Do conteúdo como veio, para notar retificação mesmo se a limpeza do texto mudar. */
		rawHash: text("raw_hash").notNull(),
		cancelled: boolean("cancelled").notNull(),
		cancelledOn: date("cancelled_on", { mode: "string" }),
		cancelReason: text("cancel_reason"),
		...timestamps(),
	},
	(table) => [
		unique("notice_communications_external_uq").on(
			table.tenantId,
			table.source,
			table.externalId,
		),
		foreignKey({
			name: "notice_communications_notice_fk",
			columns: [table.tenantId, table.noticeId],
			foreignColumns: [notices.tenantId, notices.id],
		}),
		index("notice_communications_notice_idx").on(
			table.tenantId,
			table.noticeId,
		),
	],
);

export const noticeAction = [
	"handled",
	"unhandled",
	"linked",
	"unlinked",
	"copy_received",
	"rectified",
	"cancelled",
	"reactivated",
] as const;

export interface PreviousContent {
	availableOn: string;
	publishedOn: string;
	kind: string;
	cnjNumber: string | null;
	text: string;
}

/** O que aconteceu com a publicação, com o texto anterior quando o tribunal retificou. */
/** O que fazer, ao tratar a publicação, com o que ninguém confirmou no módulo de prazos. */
export const noticeDismiss = ["nothing", "readings", "suggestions"] as const;
export type NoticeDismiss = (typeof noticeDismiss)[number];

export const noticeHistory = courtsSchema.table(
	"notice_history",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		noticeId: uuid("notice_id").notNull(),
		action: text("action", { enum: noticeAction }).notNull(),
		userId: uuid("user_id"),
		note: text("note"),
		/** Só em `handled`: o que a pessoa mandou dispensar junto. */
		dismiss: text("dismiss", { enum: noticeDismiss }),
		previous: jsonb("previous").$type<PreviousContent>(),
		...timestamps(),
	},
	(table) => [
		foreignKey({
			name: "notice_history_notice_fk",
			columns: [table.tenantId, table.noticeId],
			foreignColumns: [notices.tenantId, notices.id],
		}),
		index("notice_history_notice_idx").on(table.tenantId, table.noticeId),
	],
);

export const automaticSource = ["djen", "datajud"] as const;
export type AutomaticSource = (typeof automaticSource)[number];

/** Um alvo monitorado (OAB ou processo) numa fonte, e até onde ele já foi lido sem buraco. */
export const syncCursors = courtsSchema.table(
	"sync_cursors",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		source: text("source", { enum: automaticSource }).notNull(),
		targetKind: text("target_kind", { enum: ["oab", "proceeding"] }).notNull(),
		/** `MG:12345` ou o número CNJ. */
		targetKey: text("target_key").notNull(),
		/** Nome da advogada, usado para separar OABs de número parecido. */
		lawyerName: text("lawyer_name"),
		proceedingId: uuid("proceeding_id"),
		courtCode: text("court_code"),
		active: boolean("active").notNull(),
		activeSince: instant("active_since").notNull(),
		/** Primeiro dia lido. Antes dele, o Rito não sabe o que saiu. */
		coveredFrom: date("covered_from", { mode: "string" }),
		/** Último dia lido, fora os de `stuckDays`. Só avança depois de gravar a janela completa. */
		coveredThrough: date("covered_through", { mode: "string" }),
		/** Dias que o tribunal não entrega. As consultas leem em volta deles e tentam cada um de novo. */
		stuckDays: date("stuck_days", { mode: "string" })
			.array()
			.notNull()
			.default([]),
		/** Última vez que todos os `stuckDays` foram pedidos de novo ao tribunal. */
		stuckTriedAt: instant("stuck_tried_at"),
		lastAttemptAt: instant("last_attempt_at"),
		lastSuccessAt: instant("last_success_at"),
		failingSince: instant("failing_since"),
		failures: integer("failures").notNull().default(0),
		/** A falha atual é da fonte inteira (rede, 5xx, 429), e não só deste alvo. */
		outage: boolean("outage").notNull().default(false),
		lastError: text("last_error"),
		nextAttemptAt: instant("next_attempt_at").notNull(),
		/** Impede duas consultas do mesmo alvo ao mesmo tempo; vence sozinho se o servidor cair. */
		leaseUntil: instant("lease_until"),
		...timestamps(),
	},
	(table) => [
		unique("sync_cursors_tenant_id_uq").on(table.tenantId, table.id),
		unique("sync_cursors_target_uq").on(
			table.tenantId,
			table.source,
			table.targetKind,
			table.targetKey,
		),
	],
);

export const syncRuns = courtsSchema.table(
	"sync_runs",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		cursorId: uuid("cursor_id").notNull(),
		startedAt: instant("started_at").notNull(),
		finishedAt: instant("finished_at"),
		outcome: text("outcome", {
			enum: ["running", "succeeded", "failed", "postponed"],
		}).notNull(),
		added: integer("added").notNull().default(0),
		error: text("error"),
		...timestamps(),
	},
	(table) => [
		foreignKey({
			name: "sync_runs_cursor_fk",
			columns: [table.tenantId, table.cursorId],
			foreignColumns: [syncCursors.tenantId, syncCursors.id],
		}),
		index("sync_runs_cursor_idx").on(
			table.tenantId,
			table.cursorId,
			table.startedAt.desc(),
		),
	],
);

export const problemKind = ["unreadable", "missing", "not_yours"] as const;
export type ProblemKind = (typeof problemKind)[number];

/**
 * O que uma pessoa precisa conferir no tribunal: registro que o Rito não conseguiu ler (`unreadable`), publicação
 * conhecida que a consulta deixou de trazer (`missing`) ou deixada de fora por parecer de outra pessoa
 * (`not_yours`). Encerra sozinho se o registro voltar.
 */
export const syncProblems = courtsSchema.table(
	"sync_problems",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		source: text("source", { enum: automaticSource }).notNull(),
		kind: text("kind", { enum: problemKind }).notNull(),
		externalKey: text("external_key").notNull(),
		reason: text("reason").notNull(),
		raw: text("raw").notNull(),
		foundAt: instant("found_at").notNull(),
		resolvedAt: instant("resolved_at"),
		resolvedBy: uuid("resolved_by"),
		...timestamps(),
	},
	(table) => [
		unique("sync_problems_key_uq").on(
			table.tenantId,
			table.source,
			table.kind,
			table.externalKey,
		),
	],
);

export const alertCause = [
	"all",
	"oab",
	"unlisted",
	"partial",
	"to_check",
] as const;
export type AlertCause = (typeof alertCause)[number];

/** Um motivo de falha por fonte, para um aviso aberto não calar outro mais grave. */
export const sourceAlerts = courtsSchema.table(
	"source_alerts",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		source: text("source", { enum: automaticSource }).notNull(),
		cause: text("cause", { enum: alertCause }).notNull(),
		since: instant("since").notNull(),
		/** Quantos alvos ou registros havia no último aviso. */
		affected: integer("affected").notNull(),
		/** Vazio enquanto está dentro da tolerância. */
		notifiedAt: instant("notified_at"),
		/** O motivo passou, mas a fonte ainda não voltou por inteiro. */
		endedAt: instant("ended_at"),
		...timestamps(),
	},
	(table) => [
		unique("source_alerts_cause_uq").on(
			table.tenantId,
			table.source,
			table.cause,
		),
	],
);

/** Situação do processo no DataJud na última consulta que deu certo. */
export const datajudSnapshots = courtsSchema.table(
	"datajud_snapshots",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		proceedingId: uuid("proceeding_id").notNull(),
		cnjNumber: text("cnj_number").notNull(),
		courtCode: text("court_code").notNull(),
		found: boolean("found").notNull(),
		className: text("class_name"),
		court: text("court"),
		secrecyLevel: integer("secrecy_level"),
		/** Última atualização que o próprio DataJud declara. Costuma estar semanas atrás. */
		sourceUpdatedAt: instant("source_updated_at"),
		movementCount: integer("movement_count").notNull(),
		latestMovementAt: instant("latest_movement_at"),
		checkedAt: instant("checked_at").notNull(),
		...timestamps(),
	},
	(table) => [
		unique("datajud_snapshots_proceeding_uq").on(
			table.tenantId,
			table.proceedingId,
		),
	],
);
