import { messagingTables } from "@rito/db";
import { pgSchema } from "drizzle-orm/pg-core";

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
