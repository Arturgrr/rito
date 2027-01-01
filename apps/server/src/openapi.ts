import { writeFile } from "node:fs/promises";
import { createPool } from "@rito/db";
import pino from "pino";
import { buildApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { composeModules } from "./modules.ts";
import { JobRuntime } from "./runtime/jobs.ts";

/** Gera o contrato OpenAPI usado pelo `@rito/api-client`. Não conecta no banco. */
const env = loadEnv({
	NODE_ENV: "development",
	PUBLIC_URL: "http://localhost:3001",
	DATABASE_URL: "postgres://openapi:openapi@127.0.0.1:1/openapi",
	BETTER_AUTH_SECRET: "only-used-to-generate-the-openapi-file",
});
const logger = pino({ level: "silent" });
const pool = createPool(env.server.DATABASE_URL);
const jobs = new JobRuntime({
	databaseUrl: env.server.DATABASE_URL,
	pool,
	logger,
});
const { identity, mounted } = composeModules({ env, pool, jobs, logger });
const app = await buildApp({
	publicUrl: env.server.PUBLIC_URL,
	identity,
	modules: mounted,
	jobs,
	checkReady: async () => {},
});
const target = new URL(
	"../../../packages/api-client/openapi.json",
	import.meta.url,
);
await writeFile(target, `${JSON.stringify(app.swagger(), null, "\t")}\n`);
process.exit(0);
