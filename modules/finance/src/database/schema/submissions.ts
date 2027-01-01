import { idColumn, tenantIdColumn, timestamps } from "@rito/db";
import { sql } from "drizzle-orm";
import { text, unique, uuid } from "drizzle-orm/pg-core";
import { financeSchema } from "./base.ts";

/** Envios já gravados, para o reenvio do mesmo formulário não duplicar dinheiro. */
export const submissions = financeSchema.table(
	"submissions",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		idempotencyKey: uuid("idempotency_key").notNull(),
		/** SHA-256 da operação e dos dados: a mesma chave com outro conteúdo é recusada. */
		fingerprint: text("fingerprint").notNull(),
		/** Id do registro criado por este envio, escolhido aqui. */
		entityId: uuid("entity_id").notNull().default(sql`uuidv7()`),
		...timestamps(),
	},
	(table) => [
		unique("submissions_key_uq").on(table.tenantId, table.idempotencyKey),
	],
);
