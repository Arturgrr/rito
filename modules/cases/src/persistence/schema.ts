import type { CaseSummary, movementSource } from "@rito/contracts";
import {
	idColumn,
	instant,
	messagingTables,
	tenantIdColumn,
	timestamps,
} from "@rito/db";
import {
	boolean,
	foreignKey,
	index,
	integer,
	pgSchema,
	text,
	unique,
	uuid,
} from "drizzle-orm/pg-core";
import type { z } from "zod";

export const casesSchema = pgSchema("cases");

export const { outbox, inbox } = messagingTables(casesSchema);

export const cases = casesSchema.table(
	"cases",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		title: text("title").notNull(),
		/** Título e parte contrária sem acento, em minúsculas e sem CPF/CNPJ, para a busca. */
		searchText: text("search_text").notNull(),
		area: text("area").$type<CaseSummary["area"]>().notNull(),
		status: text("status").$type<CaseSummary["status"]>().notNull(),
		opposingParty: text("opposing_party"),
		description: text("description"),
		urgencyNotes: text("urgency_notes"),
		/**
		 * `default`: agente vê, menos se houver processo em segredo. `released`: uma pessoa liberou mesmo
		 * com segredo. `blocked`: uma pessoa escondeu.
		 */
		agentAccess: text("agent_access", {
			enum: ["default", "released", "blocked"],
		})
			.notNull()
			.default("default"),
		closedAt: instant("closed_at"),
		...timestamps(),
	},
	(table) => [
		unique("cases_tenant_id_uq").on(table.tenantId, table.id),
		index("cases_tenant_updated_idx").on(table.tenantId, table.updatedAt),
	],
);

export const caseClients = casesSchema.table(
	"case_clients",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		caseId: uuid("case_id").notNull(),
		/** Registro do módulo `clients`, conferido pelo contrato antes de gravar. */
		clientId: uuid("client_id").notNull(),
		...timestamps(),
	},
	(table) => [
		foreignKey({
			name: "case_clients_case_fk",
			columns: [table.tenantId, table.caseId],
			foreignColumns: [cases.tenantId, cases.id],
		}),
		unique("case_clients_uq").on(table.tenantId, table.caseId, table.clientId),
		index("case_clients_client_idx").on(table.tenantId, table.clientId),
	],
);

export const proceedings = casesSchema.table(
	"proceedings",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		caseId: uuid("case_id").notNull(),
		cnjNumber: text("cnj_number").notNull(),
		courtCode: text("court_code").notNull(),
		instance: text("instance", { enum: ["first", "second", "superior"] }),
		/** Classe processual, por exemplo "Procedimento Comum Cível". */
		proceedingClass: text("proceeding_class"),
		/** Vara, turma ou câmara. */
		courtUnit: text("court_unit"),
		/** Segredo de justiça. */
		sealed: boolean("sealed").notNull().default(false),
		monitored: boolean("monitored").notNull().default(true),
		...timestamps(),
	},
	(table) => [
		foreignKey({
			name: "proceedings_case_fk",
			columns: [table.tenantId, table.caseId],
			foreignColumns: [cases.tenantId, cases.id],
		}),
		unique("proceedings_tenant_id_uq").on(table.tenantId, table.id),
		unique("proceedings_tenant_cnj_uq").on(table.tenantId, table.cnjNumber),
		index("proceedings_case_idx").on(table.tenantId, table.caseId),
	],
);

export const movements = casesSchema.table(
	"movements",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		proceedingId: uuid("proceeding_id").notNull(),
		source: text("source").$type<z.output<typeof movementSource>>().notNull(),
		externalId: text("external_id").notNull(),
		occurredAt: instant("occurred_at").notNull(),
		code: integer("code"),
		title: text("title").notNull(),
		detail: text("detail"),
		...timestamps(),
	},
	(table) => [
		foreignKey({
			name: "movements_proceeding_fk",
			columns: [table.tenantId, table.proceedingId],
			foreignColumns: [proceedings.tenantId, proceedings.id],
		}),
		unique("movements_origin_uq").on(
			table.tenantId,
			table.proceedingId,
			table.source,
			table.externalId,
		),
		index("movements_recent_idx").on(
			table.tenantId,
			table.proceedingId,
			table.occurredAt,
		),
	],
);

/** Só recebe linhas novas: nenhuma tela ou rotina altera ou apaga anotação. */
export const notes = casesSchema.table(
	"notes",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		caseId: uuid("case_id").notNull(),
		authorKind: text("author_kind", { enum: ["user", "agent"] }).notNull(),
		/** Quem escreveu ou, se foi um agente, a pessoa que o conectou. */
		authorUserId: uuid("author_user_id").notNull(),
		agentClientId: text("agent_client_id"),
		body: text("body").notNull(),
		...timestamps(),
	},
	(table) => [
		foreignKey({
			name: "notes_case_fk",
			columns: [table.tenantId, table.caseId],
			foreignColumns: [cases.tenantId, cases.id],
		}),
		index("notes_case_idx").on(table.tenantId, table.caseId, table.createdAt),
	],
);
