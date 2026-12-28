import { messagingTables } from "@rito/db";
import { bigint, pgSchema } from "drizzle-orm/pg-core";

export const financeSchema = pgSchema("finance");
export const { outbox, inbox } = messagingTables(financeSchema);

/** Dinheiro é inteiro em centavos, do banco à tela. */
export const cents = (name: string) => bigint(name, { mode: "number" });
