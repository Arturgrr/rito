import {
	idColumn,
	instant,
	messagingTables,
	tenantIdColumn,
	timestamps,
} from "@rito/db";
import {
	foreignKey,
	index,
	pgSchema,
	text,
	unique,
	uuid,
} from "drizzle-orm/pg-core";

export const clientsSchema = pgSchema("clients");

export const { outbox, inbox } = messagingTables(clientsSchema);

export const clients = clientsSchema.table(
	"clients",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		kind: text("kind", { enum: ["person", "company"] }).notNull(),
		name: text("name").notNull(),
		/** Nome sem acento, em minúsculas e sem CPF/CNPJ no meio, para a busca. */
		searchName: text("search_name").notNull(),
		/** CPF ou CNPJ sem pontuação, em maiúsculas (o CNPJ novo tem letras). */
		document: text("document"),
		identityCard: text("identity_card"),
		nationality: text("nationality"),
		maritalStatus: text("marital_status"),
		occupation: text("occupation"),
		email: text("email"),
		phone: text("phone"),
		address: text("address"),
		notes: text("notes"),
		archivedAt: instant("archived_at"),
		...timestamps(),
	},
	(table) => [
		unique("clients_tenant_id_uq").on(table.tenantId, table.id),
		unique("clients_tenant_document_uq").on(table.tenantId, table.document),
		index("clients_tenant_name_idx").on(table.tenantId, table.searchName),
	],
);

export const clientContacts = clientsSchema.table(
	"client_contacts",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		clientId: uuid("client_id").notNull(),
		name: text("name").notNull(),
		/** Relação com o cliente: "filha", "contador", "sócio". */
		relationship: text("relationship"),
		phone: text("phone"),
		email: text("email"),
		notes: text("notes"),
		...timestamps(),
	},
	(table) => [
		foreignKey({
			name: "client_contacts_client_fk",
			columns: [table.tenantId, table.clientId],
			foreignColumns: [clients.tenantId, clients.id],
		}),
		index("client_contacts_client_idx").on(table.tenantId, table.clientId),
	],
);
