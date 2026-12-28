import { createModuleDb } from "@rito/db";
import { createIdentity, identityDatabase } from "@rito/identity";
import { createMailer } from "@rito/mailer";
import type { Logger, ModuleDatabase, ModuleInstance } from "@rito/module-kit";
import type { Pool } from "pg";
import type { Env } from "./env.ts";
import type { JobRuntime } from "./runtime/jobs.ts";

/** Regras de banco de todos os módulos, na ordem de migração. */
export const moduleDatabases: readonly ModuleDatabase[] = [identityDatabase];

export interface MountedModule extends ModuleInstance<unknown> {
	readonly name: string;
}

/** Único lugar que conhece todos os módulos. Cada um recebe dos outros apenas o contrato público. */
export function composeModules(input: {
	env: Env;
	pool: Pool;
	jobs: JobRuntime;
	logger: Logger;
}) {
	const { env, pool, logger } = input;
	const mailer = createMailer(env.mailer, ({ subject }) =>
		logger.warn({ subject }, "email skipped: no provider configured"),
	);
	const identity = createIdentity({
		db: createModuleDb(pool, "identity"),
		databaseUrl: env.server.DATABASE_URL,
		env: env.identity,
		publicUrl: env.server.PUBLIC_URL,
		mailer,
	});
	const mounted: MountedModule[] = [{ ...identity, name: "identity" }];
	return { identity, mounted };
}

export type Modules = ReturnType<typeof composeModules>;
