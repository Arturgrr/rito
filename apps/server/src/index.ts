import { createPool } from "@rito/db";
import pino from "pino";
import { buildApp, loggerOptions } from "./app.ts";
import { loadEnv } from "./env.ts";
import { composeModules } from "./modules.ts";
import { JobRuntime } from "./runtime/jobs.ts";

const env = loadEnv();
const logger = pino(loggerOptions(env.server.LOG_LEVEL));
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
	trustedProxies: env.server.TRUSTED_PROXIES,
	checkReady: async () => {
		await pool.query("select 1");
	},
	logger: loggerOptions(env.server.LOG_LEVEL),
});

let stopping = false;
async function stop(signal: string) {
	if (stopping) return;
	stopping = true;
	logger.info({ signal }, "stopping");
	await app.close();
	await jobs.stop();
	await identity.close();
	await pool.end();
	process.exit(0);
}
process.on("SIGTERM", () => void stop("SIGTERM"));
process.on("SIGINT", () => void stop("SIGINT"));

await jobs.start(mounted, () => identity.api.listActiveTenants());
await app.listen({ port: env.server.PORT, host: "0.0.0.0" });
