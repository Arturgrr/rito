import { idColumn, instant, tenantIdColumn, timestamps } from "@rito/db";
import { sql } from "drizzle-orm";
import { bigint, check, index, text, unique, uuid } from "drizzle-orm/pg-core";
import { documentsSchema } from "./base.ts";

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
