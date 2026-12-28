import { idColumn, instant, tenantIdColumn, timestamps } from "@rito/db";
import { sql } from "drizzle-orm";
import { integer, text, uniqueIndex } from "drizzle-orm/pg-core";
import { DOCUMENT_KINDS, documentsSchema } from "./base.ts";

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
