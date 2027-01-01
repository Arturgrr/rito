import { messagingTables } from "@rito/db";
import { identitySchema } from "./auth.ts";

export const { outbox, inbox } = messagingTables(identitySchema);
