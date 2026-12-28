import {
	idColumn,
	messagingTables,
	tenantIdColumn,
	timestamps,
} from "@rito/db";
import { text, unique, uuid } from "drizzle-orm/pg-core";
import { identitySchema } from "./auth-schema.ts";

export * from "./auth-schema.ts";

export const { outbox, inbox } = messagingTables(identitySchema);

export const oabRegistrations = identitySchema.table(
	"oab_registrations",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		userId: uuid("user_id").notNull(),
		lawyerName: text("lawyer_name").notNull(),
		number: text("number").notNull(),
		state: text("state").notNull(),
		...timestamps(),
	},
	(table) => [
		unique("oab_registrations_tenant_number_state_uq").on(
			table.tenantId,
			table.number,
			table.state,
		),
	],
);
