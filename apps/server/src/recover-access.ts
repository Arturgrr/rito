import { randomBytes } from "node:crypto";
import { createPool } from "@rito/db";
import pino from "pino";
import { loadEnv } from "./env.ts";
import { composeModules } from "./modules.ts";
import { JobRuntime } from "./runtime/jobs.ts";

// Uso, no terminal do servidor: node recover-access.mjs email@exemplo.com
const email = process.argv[2];
if (!email) {
	console.error("Informe o e-mail da conta.");
	process.exit(1);
}

const env = loadEnv();
const logger = pino({ level: "error" });
const pool = createPool(env.server.DATABASE_URL);
const jobs = new JobRuntime({
	databaseUrl: env.server.DATABASE_URL,
	pool,
	logger,
});
const { identity } = composeModules({ env, pool, jobs, logger });
const password = randomBytes(15).toString("base64url");
try {
	await identity.recoverAccess(email, password);
	console.log(
		`Senha provisória: ${password}\nEntre com ela, troque a senha e ative a verificação em duas etapas.\nSessões abertas e agentes conectados foram desligados.`,
	);
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
} finally {
	await identity.close();
	await pool.end();
}
