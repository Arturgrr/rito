import { migrateModules } from "@rito/db/migrate";
import { parseEnv } from "@rito/env";
import { migrateEnv } from "./env.ts";
import { moduleMigrations } from "./migrations.ts";

const env = parseEnv(migrateEnv);
await migrateModules({
	ownerUrl: env.DATABASE_OWNER_URL,
	appPassword: decodeURIComponent(new URL(env.DATABASE_URL).password),
	modules: moduleMigrations(),
});
console.log("Banco atualizado.");
