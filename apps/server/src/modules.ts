import { casesModule } from "@rito/cases";
import { createModuleDb } from "@rito/db";
import { docketModule } from "@rito/docket";
import { documentsModule } from "@rito/documents";
import { financeModule } from "@rito/finance";
import { createIdentity, identityDatabase } from "@rito/identity";
import { createMailer } from "@rito/mailer";
import type { Logger, ModuleDatabase, ModuleInstance } from "@rito/module-kit";
import { notificationsModule } from "@rito/notifications";
import type { Pool } from "pg";
import type { Env } from "./env.ts";
import type { JobRuntime } from "./runtime/jobs.ts";

/** Regras de banco de todos os módulos, na ordem de migração. */
export const moduleDatabases: readonly ModuleDatabase[] = [
	identityDatabase,
	casesModule.database,
	docketModule.database,
	documentsModule.database,
	financeModule.database,
	notificationsModule.database,
];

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
	const { env, pool, jobs, logger } = input;
	const mailer = createMailer(env.mailer, ({ subject }) =>
		logger.warn({ subject }, "email skipped: no provider configured"),
	);
	const base = (database: ModuleDatabase) => ({
		db: createModuleDb(pool, database),
		jobs: jobs.queueFor(database.name),
		logger,
	});

	const identity = createIdentity({
		db: createModuleDb(pool, identityDatabase),
		databaseUrl: env.server.DATABASE_URL,
		env: env.identity,
		publicUrl: env.server.PUBLIC_URL,
		mailer,
	});
	const cases = casesModule.create({
		...base(casesModule.database),
		env: {},
		deps: {},
	});
	const docket = docketModule.create({
		...base(docketModule.database),
		env: env.docket,
		deps: { identity: identity.api, cases: cases.api.cases },
	});
	const documents = documentsModule.create({
		...base(documentsModule.database),
		env: env.documents,
		deps: { ...cases.api, identity: identity.api },
	});
	const finance = financeModule.create({
		...base(financeModule.database),
		env: {},
		deps: cases.api,
	});
	const notifications = notificationsModule.create({
		...base(notificationsModule.database),
		env: env.notifications,
		deps: {
			identity: identity.api,
			...docket.api,
			system: jobs,
			mailer,
		},
	});

	const mounted: MountedModule[] = [
		{ ...identity, name: "identity" },
		{ ...cases, name: "cases" },
		{ ...docket, name: "docket" },
		{ ...documents, name: "documents" },
		{ ...finance, name: "finance" },
		{ ...notifications, name: "notifications" },
	];
	return { identity, mounted };
}

export type Modules = ReturnType<typeof composeModules>;
