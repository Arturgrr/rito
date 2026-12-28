import type { DeadlineComputation } from "@rito/contracts";
import {
	idColumn,
	instant,
	messagingTables,
	tenantIdColumn,
	timestamps,
} from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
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

export const schema = pgSchema("deadlines");
export const { outbox, inbox } = messagingTables(schema);

type Counting = "business_days" | "calendar_days";

/** O que a publicação diz sobre o prazo, para refazer a conta quando o caso ou um feriado mudar. */
export interface StoredTerm {
	/** `provisional`: não há prazo claro; é só o primeiro dia útil depois da publicação. */
	kind: "days" | "hours" | "provisional";
	/** Dias ou horas; 0 em `provisional`. */
	amount: number;
	/** `both`: o texto fala nos dois. `null`: não diz. */
	counting: Counting | "both" | null;
	/** É ato do processo, como contestação: em dias úteis sem dúvida (CPC, art. 219), se não for penal. */
	procedural: boolean;
	/** O texto ou o órgão têm sinais de matéria penal. */
	criminalSigns: boolean;
	courtCode: string;
	availableOn: CivilDate;
	publishedOn: CivilDate;
}

/** Entrada e resultado da conta, guardados juntos para uma pessoa poder refazer e conferir. */
export interface StoredCalculation {
	input: {
		courtCode: string;
		availableOn?: CivilDate | undefined;
		publishedOn?: CivilDate | undefined;
		days: number;
		counting: Counting;
		doubled: boolean;
		recess?: "suspends" | "runs" | undefined;
		locality?: string | undefined;
	};
	result: DeadlineComputation & {
		/** A outra data possível, quando a regra que vale depende do caso. */
		alternative: {
			dueOn: CivilDate;
			counting: Counting;
			recess: "suspends" | "runs";
		} | null;
	};
	/** Só em prazo que veio de publicação. */
	term?: StoredTerm;
	/** Se o caso era penal quando a conta foi feita. `null`: não deu para saber. */
	criminalCase?: boolean | null;
}

const actorColumns = () => ({
	createdByKind: text("created_by_kind", {
		enum: ["user", "agent", "system"],
	}).notNull(),
	createdByUserId: uuid("created_by_user_id"),
});

export const deadlines = schema.table(
	"deadlines",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		title: text("title").notNull(),
		notes: text("notes"),
		status: text("status", {
			enum: ["proposed", "open", "done", "dismissed"],
		}).notNull(),
		dueOn: date("due_on", { mode: "string" }).notNull(),
		/** Primeira data que o Rito calculou. Nunca muda, mesmo que a pessoa altere o vencimento. */
		computedDueOn: date("computed_due_on", { mode: "string" }),
		calculation: jsonb("calculation").$type<StoredCalculation>(),
		/** Avisos que não são da conta; os dela ficam em `calculation.result.warnings`. */
		warnings: jsonb("warnings").$type<string[]>().notNull(),
		/** Trecho da publicação ou explicação do agente que justifica o prazo. Texto não confiável. */
		excerpt: text("excerpt"),
		caseId: uuid("case_id"),
		/** Uma pessoa escolheu o caso: mudança no processo não troca mais. */
		caseSetByPerson: boolean("case_set_by_person").notNull().default(false),
		/** Número do processo da publicação, para ligar ao caso quando ele for cadastrado depois. */
		cnjNumber: text("cnj_number"),
		noticeId: uuid("notice_id"),
		/** Cópia do sigilo da publicação. O agente só lê se uma pessoa liberou o caso já como sigiloso. */
		secret: boolean("secret").notNull().default(false),
		/** Publicação original, quando esta veio de uma republicação. Liga as duas propostas. */
		republicationOf: uuid("republication_of"),
		...actorColumns(),
		confirmedAt: instant("confirmed_at"),
		confirmedByUserId: uuid("confirmed_by_user_id"),
		closedAt: instant("closed_at"),
		closedByUserId: uuid("closed_by_user_id"),
		closingNote: text("closing_note"),
		/** Sobe a cada alteração. Quem altera informa a versão que viu. */
		version: integer("version").notNull().default(1),
		...timestamps(),
	},
	(table) => [
		unique("deadlines_tenant_id_uq").on(table.tenantId, table.id),
		index("deadlines_due_idx").on(table.tenantId, table.status, table.dueOn),
		index("deadlines_case_idx").on(table.tenantId, table.caseId),
		index("deadlines_notice_idx").on(table.tenantId, table.noticeId),
		index("deadlines_unlinked_cnj_idx")
			.on(table.tenantId, table.cnjNumber)
			.where(sql`${table.caseId} is null`),
		// Última trava: o que não nasceu de uma pessoa só sai de "proposed" com alguém respondendo por isso.
		check(
			"deadlines_human_confirmation",
			sql`${table.status} not in ('open', 'done') or ${table.confirmedByUserId} is not null`,
		),
		check(
			"deadlines_human_closing",
			sql`${table.status} not in ('done', 'dismissed') or ${table.closedByUserId} is not null`,
		),
	],
);

export const deadlineHistory = schema.table(
	"deadline_history",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		deadlineId: uuid("deadline_id").notNull(),
		action: text("action", {
			enum: [
				"created",
				"proposed",
				"confirmed",
				"edited",
				"completed",
				"dismissed",
				"reopened",
				"case_linked",
				"closure_removed",
				"recalculated",
				"notice_rectified",
				"notice_cancelled",
				"notice_reactivated",
			],
		}).notNull(),
		actorKind: text("actor_kind", {
			enum: ["user", "agent", "system"],
		}).notNull(),
		actorUserId: uuid("actor_user_id"),
		changes: jsonb("changes")
			.$type<Record<string, { from: string | null; to: string | null }>>()
			.notNull(),
		reason: text("reason"),
		occurredAt: instant("occurred_at").notNull().defaultNow(),
	},
	(table) => [
		foreignKey({
			columns: [table.tenantId, table.deadlineId],
			foreignColumns: [deadlines.tenantId, deadlines.id],
		}),
		index("deadline_history_deadline_idx").on(table.tenantId, table.deadlineId),
	],
);

/**
 * O que já aconteceu com cada publicação. Os eventos podem chegar repetidos ou fora de ordem, e a linha
 * também serve de trava: quem mexe nos prazos de uma publicação a segura até o fim da transação.
 */
export const noticeStates = schema.table(
	"notice_states",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		noticeId: uuid("notice_id").notNull(),
		/** As propostas já foram criadas. */
		proposedAt: instant("proposed_at"),
		/** Última alteração do tribunal já aplicada. */
		changedAt: instant("changed_at"),
		/** Última ligação com um caso já aplicada. */
		linkedAt: instant("linked_at"),
		/** Uma pessoa escolheu o caso em `linkedCaseId` (ou nenhum). Vale mais que o número do processo. */
		linkedByPerson: boolean("linked_by_person").notNull().default(false),
		linkedCaseId: uuid("linked_case_id"),
		/** Sinal de segredo de justiça. Uma vez marcado, não sai. Nulo: a publicação ainda não chegou. */
		secret: boolean("secret"),
	},
	(table) => [
		unique("notice_states_notice_uq").on(table.tenantId, table.noticeId),
	],
);

export const tasks = schema.table(
	"tasks",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		title: text("title").notNull(),
		notes: text("notes"),
		status: text("status", { enum: ["open", "done"] }).notNull(),
		dueOn: date("due_on", { mode: "string" }),
		caseId: uuid("case_id"),
		deadlineId: uuid("deadline_id"),
		...actorColumns(),
		completedAt: instant("completed_at"),
		completedByUserId: uuid("completed_by_user_id"),
		version: integer("version").notNull().default(1),
		...timestamps(),
	},
	(table) => [
		foreignKey({
			columns: [table.tenantId, table.deadlineId],
			foreignColumns: [deadlines.tenantId, deadlines.id],
		}),
		index("tasks_due_idx").on(table.tenantId, table.status, table.dueOn),
		index("tasks_case_idx").on(table.tenantId, table.caseId),
		check(
			"tasks_human_completion",
			sql`${table.status} <> 'done' or ${table.completedByUserId} is not null`,
		),
	],
);

/** Feriados e suspensões que o escritório cadastrou. Adiam prazo, então só pessoa grava. */
export const courtClosures = schema.table(
	"court_closures",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		courtCode: text("court_code").notNull(),
		locality: text("locality"),
		startsOn: date("starts_on", { mode: "string" }).notNull(),
		endsOn: date("ends_on", { mode: "string" }).notNull(),
		kind: text("kind", { enum: ["closed", "suspended"] }).notNull(),
		reason: text("reason").notNull(),
		/** Portaria ou link que prova o feriado. */
		source: text("source"),
		createdByUserId: uuid("created_by_user_id").notNull(),
		...timestamps(),
	},
	(table) => [
		index("court_closures_court_idx").on(table.tenantId, table.courtCode),
		check(
			"court_closures_period",
			sql`${table.endsOn} >= ${table.startsOn} and ${table.endsOn} - ${table.startsOn} <= 60`,
		),
	],
);
