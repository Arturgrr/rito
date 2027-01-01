import { type ModuleDatabase, retry } from "@rito/module-kit";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { APP_ROLE, DISPATCHER_ROLE, moduleRole } from "./roles.ts";

const MIGRATIONS_SCHEMA = "rito_migrations";
const LOCK_KEY = 7_261_001;

export interface ModuleMigration {
	readonly database: ModuleDatabase;
	readonly migrationsFolder: string;
}

export class IsolationError extends Error {
	override name = "IsolationError";
}

/**
 * Roda com o usuário dono do banco, nunca com o do servidor. Cria os papéis, aplica as migrações de
 * cada módulo e (re)aplica a proteção em TODAS as tabelas. Recusa a subida se alguma tabela não
 * puder ser protegida, para que esquecer o `tenant_id` seja um erro visível e não um vazamento.
 */
export async function migrateModules(input: {
	ownerUrl: string;
	/** Senha do papel `rito_app`. Omitida, a senha atual é mantida. */
	appPassword?: string;
	modules: readonly ModuleMigration[];
}): Promise<void> {
	const client = new pg.Client({ connectionString: input.ownerUrl });
	await client.connect();
	try {
		await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
		const names = input.modules.map(({ database }) => database.name);
		// Papéis valem para o servidor inteiro: duas migrações em bancos diferentes podem se cruzar.
		await retry(() => ensureRoles(client, names, input.appPassword), {
			attempts: 8,
			baseDelayMs: 25,
		});
		for (const { database, migrationsFolder } of input.modules) {
			await migrate(drizzle({ client }), {
				migrationsFolder,
				migrationsSchema: MIGRATIONS_SCHEMA,
				migrationsTable: database.name,
			});
			await client.query("begin");
			await applyIsolation(client, database);
			await client.query("commit");
		}
		await giveQueuesToServer(client);
	} catch (error) {
		await client.query("rollback").catch(() => {});
		throw error;
	} finally {
		await client.end();
	}
}

/**
 * O schema das filas é do servidor, que cuida da estrutura dele. Um backup restaurado com `--no-owner` deixa
 * tudo com o dono do banco e o servidor não subiria; por isso a posse é refeita a cada migração.
 */
async function giveQueuesToServer(client: pg.Client) {
	await client.query(
		`create schema if not exists pgboss authorization ${APP_ROLE}`,
	);
	await client.query(`
		do $$
		declare item record;
		begin
			if (select nspowner = '${APP_ROLE}'::regrole from pg_namespace where nspname = 'pgboss') then
				return;
			end if;
			alter schema pgboss owner to ${APP_ROLE};
			for item in
				select 'table' as kind, c.oid::regclass::text as name from pg_class c
				 where c.relnamespace = 'pgboss'::regnamespace and c.relkind in ('r', 'p', 'v')
				union all
				select 'type', t.oid::regtype::text from pg_type t
				 where t.typnamespace = 'pgboss'::regnamespace and t.typtype = 'e'
				union all
				select 'routine', p.oid::regprocedure::text from pg_proc p
				 where p.pronamespace = 'pgboss'::regnamespace
			loop
				execute format('alter %s %s owner to ${APP_ROLE}', item.kind, item.name);
			end loop;
		end $$`);
}

async function ensureRoles(
	client: pg.Client,
	modules: string[],
	appPassword: string | undefined,
) {
	const { rows } = await client.query<{ rolname: string }>(
		"select rolname from pg_roles where rolname like 'rito\\_%'",
	);
	const existing = new Set(rows.map((row) => row.rolname));
	if (!existing.has(APP_ROLE)) {
		await client.query(
			`create role ${APP_ROLE} login nosuperuser nocreatedb nocreaterole nobypassrls noinherit`,
		);
	}
	if (appPassword) {
		await client.query(
			`alter role ${APP_ROLE} password ${client.escapeLiteral(appPassword)}`,
		);
	}
	for (const role of [DISPATCHER_ROLE, ...modules.map(moduleRole)]) {
		if (!existing.has(role)) {
			await client.query(`create role ${role} nologin nobypassrls`);
		}
		const { rows: member } = await client.query(
			`select 1 from pg_auth_members m
			   join pg_roles r on r.oid = m.roleid
			   join pg_roles u on u.oid = m.member
			  where r.rolname = $1 and u.rolname = $2 and m.set_option`,
			[role, APP_ROLE],
		);
		if (member.length === 0) {
			await client.query(
				`grant ${role} to ${APP_ROLE} with inherit false, set true`,
			);
		}
	}
}

const CURRENT_TENANT =
	"nullif(current_setting('app.tenant_id', true), '')::uuid";
/** Sem contexto definido conta como agente, isto é, sem permissão de escrita. */
const NOT_AGENT =
	"coalesce(current_setting('app.actor_kind', true), '') in ('user', 'system')";

async function applyIsolation(client: pg.Client, database: ModuleDatabase) {
	const schema = database.name;
	const role = moduleRole(schema);
	const globals = new Set(database.globalTables ?? []);
	const agentInsertable = new Map([
		// O agente não assina evento em nome de pessoa.
		["outbox", "actor->>'kind' = 'agent'"],
		...Object.entries(database.agentInsertable ?? {}),
	]);

	const { rows: tables } = await client.query<{
		name: string;
		tenant_ok: boolean;
	}>(
		`select c.relname as name,
		        exists (select 1 from pg_attribute a
		                 where a.attrelid = c.oid and a.attname = 'tenant_id'
		                   and a.atttypid = 'uuid'::regtype and a.attnotnull) as tenant_ok
		   from pg_class c join pg_namespace n on n.oid = c.relnamespace
		  where n.nspname = $1 and c.relkind in ('r', 'p')
		  order by c.relname`,
		[schema],
	);
	const known = new Set(tables.map((table) => table.name));
	for (const name of [...globals, ...agentInsertable.keys()]) {
		if (!known.has(name)) {
			throw new IsolationError(
				`Módulo ${schema}: a tabela "${name}" está nas regras mas não existe no banco.`,
			);
		}
	}
	await assertForeignKeys(client, schema, globals);

	await client.query(`grant usage on schema "${schema}" to ${role}`);
	await client.query(
		`grant select, insert, update, delete on all tables in schema "${schema}" to ${role}`,
	);
	await client.query(
		`grant usage, select on all sequences in schema "${schema}" to ${role}`,
	);

	for (const { name, tenant_ok } of tables) {
		if (globals.has(name)) continue;
		if (!tenant_ok) {
			throw new IsolationError(
				`Módulo ${schema}: a tabela "${name}" precisa de "tenant_id uuid not null".`,
			);
		}
		const table = `"${schema}"."${name}"`;
		const condition = agentInsertable.get(name);
		const agentInsert = condition
			? `${NOT_AGENT} or (${condition})`
			: NOT_AGENT;
		await client.query(`
			alter table ${table} enable row level security;
			alter table ${table} force row level security;
			drop policy if exists tenant_isolation on ${table};
			create policy tenant_isolation on ${table} as permissive for all to ${role}
				using (tenant_id = ${CURRENT_TENANT}) with check (tenant_id = ${CURRENT_TENANT});
			drop policy if exists agent_insert on ${table};
			create policy agent_insert on ${table} as restrictive for insert to ${role}
				with check (${agentInsert});
			drop policy if exists agent_update on ${table};
			create policy agent_update on ${table} as restrictive for update to ${role}
				using (true) with check (${NOT_AGENT});
			drop policy if exists agent_delete on ${table};
			create policy agent_delete on ${table} as restrictive for delete to ${role}
				using (${NOT_AGENT});
		`);
	}

	await client.query(`
		grant usage on schema "${schema}" to ${DISPATCHER_ROLE};
		grant select, update, delete on "${schema}".outbox to ${DISPATCHER_ROLE};
		drop policy if exists dispatcher on "${schema}".outbox;
		create policy dispatcher on "${schema}".outbox as permissive for all to ${DISPATCHER_ROLE}
			using (true) with check (true);
	`);
}

/**
 * Chave estrangeira não passa pelo RLS. Por isso ela não pode sair do schema do módulo e, entre
 * tabelas de escritório, precisa incluir `tenant_id`; senão daria para apontar para dado de outro.
 */
async function assertForeignKeys(
	client: pg.Client,
	schema: string,
	globals: ReadonlySet<string>,
) {
	const { rows } = await client.query<{
		name: string;
		source: string;
		target: string;
		target_schema: string;
		has_tenant: boolean;
	}>(
		`select k.conname as name, s.relname as source, t.relname as target,
		        tn.nspname as target_schema,
		        exists (select 1 from unnest(k.conkey, k.confkey) as p(src, dst)
		                  join pg_attribute a on a.attrelid = k.conrelid and a.attnum = p.src
		                  join pg_attribute b on b.attrelid = k.confrelid and b.attnum = p.dst
		                 where a.attname = 'tenant_id' and b.attname = 'tenant_id') as has_tenant
		   from pg_constraint k
		   join pg_class s on s.oid = k.conrelid
		   join pg_namespace sn on sn.oid = s.relnamespace
		   join pg_class t on t.oid = k.confrelid
		   join pg_namespace tn on tn.oid = t.relnamespace
		  where k.contype = 'f' and (sn.nspname = $1 or tn.nspname = $1)`,
		[schema],
	);
	for (const key of rows) {
		if (key.target_schema !== schema) {
			throw new IsolationError(
				`Módulo ${schema}: a chave "${key.name}" cruza schemas.`,
			);
		}
		const bothTenant = !globals.has(key.source) && !globals.has(key.target);
		if (bothTenant && !key.has_tenant) {
			throw new IsolationError(
				`Módulo ${schema}: a chave "${key.name}" precisa incluir tenant_id dos dois lados.`,
			);
		}
	}
}
