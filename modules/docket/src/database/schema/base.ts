import { messagingTables } from "@rito/db";
import { pgSchema } from "drizzle-orm/pg-core";

export const docketSchema = pgSchema("docket");
export const { outbox, inbox } = messagingTables(docketSchema);
