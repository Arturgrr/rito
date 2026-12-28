import {
	idColumn,
	instant,
	messagingTables,
	tenantIdColumn,
	timestamps,
} from "@rito/db";
import { sql } from "drizzle-orm";
import {
	bigint,
	check,
	date,
	foreignKey,
	index,
	integer,
	jsonb,
	pgSchema,
	text,
	unique,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

export const DOCUMENT_KINDS = [
	"initial_petition",
	"defense",
	"reply",
	"motion",
	"appeal",
	"power_of_attorney",
	"contract",
	"notice",
	"opinion",
	"other",
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const documentsSchema = pgSchema("documents");

export const { outbox, inbox } = messagingTables(documentsSchema);

/** Modelo do escritório. O conteúdo tem campos como `{{cliente.nome}}`. */
export const templates = documentsSchema.table(
	"templates",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		name: text("name").notNull(),
		kind: text("kind", { enum: DOCUMENT_KINDS }).notNull(),
		content: text("content").notNull(),
		/** Sobe a cada gravação; quem salva informa a que leu. */
		revision: integer("revision").notNull().default(1),
		archivedAt: instant("archived_at"),
		...timestamps(),
	},
	(table) => [
		uniqueIndex("templates_tenant_name_uq")
			.on(table.tenantId, sql`lower(${table.name})`)
			.where(sql`${table.archivedAt} is null`),
	],
);

/**
 * Não guarda situação nem versão atual: as duas saem das tabelas abaixo. Assim o agente de IA, que o
 * banco proíbe de alterar linha, acrescenta versão sem tocar no documento, e não consegue aprovar.
 */
export const documents = documentsSchema.table(
	"documents",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		title: text("title").notNull(),
		/** Título com dado pessoal trocado por `***`. Agente de IA só vê e só pesquisa este. */
		agentTitle: text("agent_title").notNull(),
		kind: text("kind", { enum: DOCUMENT_KINDS }).notNull(),
		caseId: uuid("case_id"),
		clientId: uuid("client_id"),
		/** Processo do caso usado nos campos, quando há mais de um. */
		proceedingId: uuid("proceeding_id"),
		/** Quem assina, quando há mais de uma OAB. */
		oabRegistrationId: uuid("oab_registration_id"),
		templateId: uuid("template_id"),
		createdByKind: text("created_by_kind", {
			enum: ["user", "agent"],
		}).notNull(),
		createdByUserId: uuid("created_by_user_id").notNull(),
		revision: integer("revision").notNull().default(1),
		deletedAt: instant("deleted_at"),
		...timestamps(),
	},
	(table) => [
		unique("documents_tenant_id_uq").on(table.tenantId, table.id),
		index("documents_case_idx").on(table.tenantId, table.caseId),
		index("documents_client_idx").on(table.tenantId, table.clientId),
	],
);

/**
 * Só aceita INSERT. Um gatilho escrito à mão na migração `init` recusa UPDATE, DELETE e TRUNCATE de
 * qualquer papel; o Drizzle não sabe gerar gatilho, então preserve-o se refizer a migração.
 */
export const documentVersions = documentsSchema.table(
	"document_versions",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		documentId: uuid("document_id").notNull(),
		number: integer("number").notNull(),
		/** Com `{{oculto.<id>}}` no lugar de dado pessoal. Ver `core/personal-data.ts`. */
		content: text("content").notNull(),
		/**
		 * Valores que apareceram pela primeira vez nesta versão, por id. Os de um marcador podem estar em
		 * qualquer versão do mesmo documento. Nunca vai para agente.
		 */
		hidden: jsonb("hidden").$type<Record<string, string>>().notNull(),
		note: text("note"),
		authorKind: text("author_kind", { enum: ["user", "agent"] }).notNull(),
		/** Nas versões de agente, a pessoa que autorizou o agente. */
		authorUserId: uuid("author_user_id").notNull(),
		agentClientId: text("agent_client_id"),
		...timestamps(),
	},
	(table) => [
		unique("document_versions_number_uq").on(
			table.tenantId,
			table.documentId,
			table.number,
		),
		unique("document_versions_document_id_uq").on(
			table.tenantId,
			table.documentId,
			table.id,
		),
		foreignKey({
			name: "document_versions_document_fk",
			columns: [table.tenantId, table.documentId],
			foreignColumns: [documents.tenantId, documents.id],
		}),
		check("document_versions_number_ck", sql`${table.number} > 0`),
	],
);

/** Aprovação de uma versão específica. Reabrir preenche `revokedAt`; a linha fica como histórico. */
export const documentApprovals = documentsSchema.table(
	"document_approvals",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		documentId: uuid("document_id").notNull(),
		versionId: uuid("version_id").notNull(),
		/** Valores dos campos na hora da aprovação. Mudar o cadastro depois não muda a peça aprovada. */
		fieldValues: jsonb("field_values")
			.$type<Record<string, string>>()
			.notNull(),
		approvedByUserId: uuid("approved_by_user_id").notNull(),
		revokedAt: instant("revoked_at"),
		revokedByUserId: uuid("revoked_by_user_id"),
		...timestamps(),
	},
	(table) => [
		uniqueIndex("document_approvals_active_uq")
			.on(table.tenantId, table.documentId)
			.where(sql`${table.revokedAt} is null`),
		unique("document_approvals_document_id_uq").on(
			table.tenantId,
			table.documentId,
			table.id,
		),
		foreignKey({
			name: "document_approvals_version_fk",
			columns: [table.tenantId, table.documentId, table.versionId],
			foreignColumns: [
				documentVersions.tenantId,
				documentVersions.documentId,
				documentVersions.id,
			],
		}),
	],
);

/** Protocolo feito fora do Rito e anotado por uma pessoa. */
export const documentFilings = documentsSchema.table(
	"document_filings",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		documentId: uuid("document_id").notNull(),
		approvalId: uuid("approval_id").notNull(),
		filedOn: date("filed_on", { mode: "string" }).notNull(),
		protocolNumber: text("protocol_number").notNull(),
		recordedByUserId: uuid("recorded_by_user_id").notNull(),
		...timestamps(),
	},
	(table) => [
		unique("document_filings_document_uq").on(table.tenantId, table.documentId),
		foreignKey({
			name: "document_filings_approval_fk",
			columns: [table.tenantId, table.documentId, table.approvalId],
			foreignColumns: [
				documentApprovals.tenantId,
				documentApprovals.documentId,
				documentApprovals.id,
			],
		}),
	],
);

export const files = documentsSchema.table(
	"files",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		caseId: uuid("case_id"),
		clientId: uuid("client_id"),
		name: text("name").notNull(),
		/** Descoberto pelo conteúdo, não pelo que o navegador informou. */
		mediaType: text("media_type").notNull(),
		sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
		sha256: text("sha256").notNull(),
		storageKey: text("storage_key").notNull(),
		uploadedByUserId: uuid("uploaded_by_user_id").notNull(),
		/** Vazio enquanto os bytes não chegaram ao armazenamento. Antes disso o arquivo não aparece. */
		storedAt: instant("stored_at"),
		deletedAt: instant("deleted_at"),
		deletedByUserId: uuid("deleted_by_user_id"),
		/** Os bytes já foram apagados do armazenamento. */
		purgedAt: instant("purged_at"),
		...timestamps(),
	},
	(table) => [
		unique("files_tenant_storage_key_uq").on(table.tenantId, table.storageKey),
		index("files_case_idx").on(table.tenantId, table.caseId),
		index("files_client_idx").on(table.tenantId, table.clientId),
		check(
			"files_link_ck",
			sql`${table.caseId} is not null or ${table.clientId} is not null`,
		),
	],
);
