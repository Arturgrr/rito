import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { moduleMigrations } from "../src/migrations.ts";
import { moduleDatabases } from "../src/modules.ts";

let database: TestDatabase;
beforeAll(async () => {
	database = await createTestDatabase(moduleMigrations());
});
afterAll(() => database?.close());

test("no banco, agente de IA só insere nas tabelas desta lista", () => {
	const insertable = moduleDatabases.flatMap(({ name, agentInsertable }) =>
		Object.keys(agentInsertable ?? {}).map((table) => `${name}.${table}`),
	);
	expect(insertable.sort()).toEqual([
		"agenda.appointments",
		"cases.notes",
		"deadlines.deadline_history",
		"deadlines.deadlines",
		"deadlines.tasks",
		"documents.document_versions",
		"documents.documents",
	]);
});

test("toda tabela de módulo tem isolamento por escritório ligado e forçado", async () => {
	const names = moduleDatabases.map(({ name }) => name);
	const unprotected = await database.asOwner<{ table: string }>(
		`select n.nspname || '.' || c.relname as table
		   from pg_class c join pg_namespace n on n.oid = c.relnamespace
		  where n.nspname = any($1) and c.relkind in ('r', 'p')
		    and not (c.relrowsecurity and c.relforcerowsecurity)`,
		[names],
	);
	const globals = moduleDatabases.flatMap(({ name, globalTables }) =>
		(globalTables ?? []).map((table) => `${name}.${table}`),
	);
	expect(unprotected.map((row) => row.table).sort()).toEqual(globals.sort());
	expect(globals.every((table) => table.startsWith("identity."))).toBe(true);
});

test("o papel de um módulo não acessa o schema de outro", async () => {
	const crossed = await database.asOwner(
		`select r.rolname, n.nspname
		   from pg_roles r cross join pg_namespace n
		  where r.rolname like 'rito\\_mod\\_%' and n.nspname = any($1)
		    and r.rolname <> 'rito_mod_' || n.nspname
		    and has_schema_privilege(r.oid, n.oid, 'usage')`,
		[moduleDatabases.map(({ name }) => name)],
	);
	expect(crossed).toEqual([]);
});
