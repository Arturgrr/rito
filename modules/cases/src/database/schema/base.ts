import { messagingTables } from "@rito/db";
import { pgSchema } from "drizzle-orm/pg-core";

export const casesSchema = pgSchema("cases");
export const { outbox, inbox } = messagingTables(casesSchema);
