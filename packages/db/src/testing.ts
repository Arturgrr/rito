import { randomBytes } from "node:crypto";
import type { EventEnvelope, Subscription } from "@rito/module-kit";
import pg from "pg";
import { type ModuleMigration, migrateModules } from "./migrate.ts";
import { createModuleDb, type ModuleDb } from "./module-db.ts";
import { drainOutbox } from "./outbox.ts";
import { createPool } from "./pool.ts";
import { APP_ROLE } from "./roles.ts";

const OWNER_URL =
	process.env.TEST_DATABASE_URL ??
	"postgres://rito_owner:dev-only@127.0.0.1:5439/rito";
const APP_PASSWORD = "test-only-app-password";

export interface TestDatabase {
	readonly ownerUrl: string;
	readonly appUrl: string;
	/** Conexão como o servidor real: sem superusuário, sujeita a RLS. */
	readonly pool: pg.Pool;
	forModule(name: string): ModuleDb;
	/** SQL como dono do banco, só para preparar ou conferir dados no teste. */
	asOwner<Row extends pg.QueryResultRow>(
		query: string,
		values?: unknown[],
	): Promise<Row[]>;
	/** Eventos ainda não entregues na caixa de saída do módulo. */
	pendingEvents(module: string): Promise<EventEnvelope[]>;
	close(): Promise<void>;
}

/** Banco descartável com as migrações dos módulos pedidos. Precisa de `pnpm db:up`. */
export async function createTestDatabase(
	modules: readonly ModuleMigration[],
): Promise<TestDatabase> {
	const name = `rito_test_${randomBytes(6).toString("hex")}`;
	const admin = new pg.Client({ connectionString: OWNER_URL });
	await admin.connect();
	await admin.query(`create database ${name}`);
	await admin.end();

	const ownerUrl = withDatabase(OWNER_URL, name);
	try {
		await migrateModules({ ownerUrl, appPassword: APP_PASSWORD, modules });
	} catch (error) {
		await dropDatabase(name);
		throw error;
	}

	const app = new URL(ownerUrl);
	app.username = APP_ROLE;
	app.password = APP_PASSWORD;
	const appUrl = app.toString();
	const pool = createPool(appUrl, { max: 5 });
	const owner = new pg.Pool({ connectionString: ownerUrl, max: 2 });
	owner.on("error", () => {});

	return {
		ownerUrl,
		appUrl,
		pool,
		forModule(name) {
			const found = modules.find(({ database }) => database.name === name);
			if (!found) throw new Error(`Módulo ${name} não está neste banco.`);
			return createModuleDb(pool, found.database);
		},
		asOwner: async (query, values) => (await owner.query(query, values)).rows,
		async pendingEvents(module) {
			const { rows } = await owner.query(
				`select id, tenant_id as "tenantId", name, payload, actor, occurred_at as "occurredAt"
				   from "${module}".outbox where dispatched_at is null order by id`,
			);
			return rows;
		},
		async close() {
			await pool.end();
			await owner.end();
			await dropDatabase(name);
		},
	};
}

/** Entrega na hora os eventos de um módulo aos assinantes, como a fila faz em produção. */
export async function deliverEvents(
	database: TestDatabase,
	module: string,
	subscriptions: readonly Subscription[],
): Promise<void> {
	await drainOutbox(database.pool, module, async (events) => {
		for (const event of events) {
			for (const subscription of subscriptions) {
				if (subscription.event.name !== event.name) continue;
				await subscription.handle(
					{
						tenantId: event.tenantId,
						actor: { kind: "system", job: subscription.handler },
						requestId: event.id,
					},
					event,
				);
			}
		}
	});
}

async function dropDatabase(name: string) {
	const client = new pg.Client({ connectionString: OWNER_URL });
	await client.connect();
	await client.query(`drop database if exists ${name} with (force)`);
	await client.end();
}

function withDatabase(url: string, database: string): string {
	const copy = new URL(url);
	copy.pathname = `/${database}`;
	return copy.toString();
}
