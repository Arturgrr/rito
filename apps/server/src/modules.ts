import { agendaModule } from "@rito/agenda";
import { auditModule } from "@rito/audit";
import { casesModule } from "@rito/cases";
import { clientsModule } from "@rito/clients";
import { courtsModule } from "@rito/courts";
import { createModuleDb } from "@rito/db";
import { deadlinesModule } from "@rito/deadlines";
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
	clientsModule.database,
	casesModule.database,
	deadlinesModule.database,
	courtsModule.database,
	agendaModule.database,
	documentsModule.database,
	financeModule.database,
	notificationsModule.database,
	auditModule.database,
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
	const clients = clientsModule.create({
		...base(clientsModule.database),
		env: {},
		deps: {},
	});
	const cases = casesModule.create({
		...base(casesModule.database),
		env: {},
		deps: { clients: clients.api },
	});
	const deadlines = deadlinesModule.create({
		...base(deadlinesModule.database),
		env: {},
		deps: { cases: cases.api },
	});
	const courts = courtsModule.create({
		...base(courtsModule.database),
		env: env.courts,
		deps: {
			identity: identity.api,
			cases: cases.api,
			deadlines: deadlines.api,
		},
	});
	const agenda = agendaModule.create({
		...base(agendaModule.database),
		env: {},
		deps: { cases: cases.api },
	});
	const documents = documentsModule.create({
		...base(documentsModule.database),
		env: env.documents,
		deps: { cases: cases.api, clients: clients.api, identity: identity.api },
	});
	const finance = financeModule.create({
		...base(financeModule.database),
		env: {},
		deps: { clients: clients.api, cases: cases.api },
	});
	const notifications = notificationsModule.create({
		...base(notificationsModule.database),
		env: env.notifications,
		deps: {
			identity: identity.api,
			deadlines: deadlines.api,
			agenda: agenda.api,
			courts: courts.api,
			system: jobs,
			mailer,
		},
	});
	const audit = auditModule.create({
		...base(auditModule.database),
		env: {},
		deps: {},
	});

	const mounted: MountedModule[] = [
		{ ...identity, name: "identity" },
		{ ...clients, name: "clients" },
		{ ...cases, name: "cases" },
		{ ...deadlines, name: "deadlines" },
		{ ...courts, name: "courts" },
		{ ...agenda, name: "agenda" },
		{ ...documents, name: "documents" },
		{ ...finance, name: "finance" },
		{ ...notifications, name: "notifications" },
		{ ...audit, name: "audit" },
	];
	return { identity, mounted };
}

export type Modules = ReturnType<typeof composeModules>;
