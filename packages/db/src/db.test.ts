import { fileURLToPath } from "node:url";
import { defineEvent, systemContext } from "@rito/module-kit";
import { asAgent, testContext } from "@rito/module-kit/testing";
import { sql } from "drizzle-orm";
import { pgSchema, text } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, expect, test } from "vitest";
import { z } from "zod";
import { migrateModules } from "./migrate.ts";
import { DatabaseError } from "./module-db.ts";
import { drainOutbox } from "./outbox.ts";
import { createTestDatabase, type TestDatabase } from "./testing.ts";

const fixture = (name: string) => ({
	database: {
		name: "sample",
		agentInsertable: { notes: "body <> 'proibido'" },
	},
	migrationsFolder: fileURLToPath(
		new URL(`../test-fixtures/${name}`, import.meta.url),
	),
});
const happened = defineEvent("sample.happened", z.object({ n: z.number() }));

let database: TestDatabase;
beforeAll(async () => {
	database = await createTestDatabase([fixture("good")]);
});
afterAll(() => database?.close());

const things = pgSchema("sample").table("things", { title: text("title") });

const insertThing = (tenantId: string, title: string) =>
	sql`insert into sample.things (tenant_id, title) values (${tenantId}, ${title})`;

test("um escritório não lê, altera nem grava dado de outro", async () => {
	const db = database.forModule("sample");
	const a = testContext();
	const b = testContext();
	await db.run(a, ({ tx }) => tx.execute(insertThing(a.tenantId, "de A")));

	const seen = await db.run(b, ({ tx }) => tx.select().from(things));
	expect(seen).toHaveLength(0);
	const updated = await db.run(b, ({ tx }) =>
		tx.update(things).set({ title: "invadido" }).returning(),
	);
	expect(updated).toHaveLength(0);
	await expect(
		db.run(b, ({ tx }) => tx.execute(insertThing(a.tenantId, "forjado"))),
	).rejects.toThrow();
});

test("sem passar por run, o usuário do servidor não acessa nada", async () => {
	await expect(
		database.pool.query("select * from sample.things"),
	).rejects.toThrow(/permission denied/);
});

test("no banco, agente de IA só insere onde é permitido e nunca altera ou apaga", async () => {
	const db = database.forModule("sample");
	const user = testContext();
	const agent = asAgent(user);
	await db.run(user, ({ tx }) =>
		tx.execute(insertThing(user.tenantId, "original")),
	);

	await db.run(agent, ({ tx }) =>
		tx.execute(
			sql`insert into sample.notes (tenant_id, body) values (${user.tenantId}, 'rascunho')`,
		),
	);
	await expect(
		db.run(agent, ({ tx }) =>
			tx.execute(
				sql`insert into sample.notes (tenant_id, body) values (${user.tenantId}, 'proibido')`,
			),
		),
	).rejects.toThrow();
	await expect(
		db.run(agent, ({ tx }) => tx.execute(insertThing(user.tenantId, "x"))),
	).rejects.toThrow();
	await expect(
		db.run(agent, ({ tx }) =>
			tx.execute(sql`update sample.things set title = 'x'`),
		),
	).rejects.toThrow();
	await db.run(agent, ({ tx }) => tx.execute(sql`delete from sample.things`));

	const left = await db.run(user, ({ tx }) => tx.select().from(things));
	expect(left).toEqual([{ title: "original" }]);
});

test("evento só sai se a transação terminar, e só é marcado se a entrega der certo", async () => {
	const db = database.forModule("sample");
	const ctx = testContext();
	await expect(
		db.run(ctx, async ({ publish }) => {
			await publish(happened, { n: 1 });
			throw new Error("desfaz");
		}),
	).rejects.toThrow("desfaz");
	expect(await database.pendingEvents("sample")).toHaveLength(0);

	await db.run(ctx, ({ publish }) => publish(happened, { n: 2 }));
	await expect(
		drainOutbox(database.pool, "sample", async () => {
			throw new Error("fila fora");
		}),
	).rejects.toThrow("fila fora");
	const delivered: unknown[] = [];
	await drainOutbox(database.pool, "sample", async (events) => {
		delivered.push(...events.map((event) => event.payload));
	});
	expect(delivered).toEqual([{ n: 2 }]);
	expect(await database.pendingEvents("sample")).toHaveLength(0);
});

test("runOnce trata o mesmo evento uma vez só, mesmo entregue de novo", async () => {
	const db = database.forModule("sample");
	const ctx = systemContext(testContext().tenantId, "teste");
	const event = { id: "0197f3f0-0000-7000-8000-000000000001" };
	let runs = 0;
	const work = async () => {
		runs += 1;
	};
	await expect(
		db.runOnce(ctx, event, "h", async () => {
			throw new Error("falhou");
		}),
	).rejects.toThrow("falhou");
	expect(await db.runOnce(ctx, event, "h", work)).toBe(true);
	expect(await db.runOnce(ctx, event, "h", work)).toBe(false);
	expect(runs).toBe(1);
});

test("a migração recusa tabela sem tenant_id e chave que ignora o escritório", async () => {
	await expect(
		createTestDatabase([
			{ ...fixture("no-tenant"), database: { name: "sample" } },
		]),
	).rejects.toThrow(/leaky.*tenant_id/);
	await expect(
		createTestDatabase([
			{ ...fixture("loose-fk"), database: { name: "sample" } },
		]),
	).rejects.toThrow(/precisa incluir tenant_id/);
});

test("erro do banco não carrega os valores gravados", async () => {
	const db = database.forModule("sample");
	const ctx = testContext();
	const error = await db
		.run(ctx, ({ tx }) => tx.execute(insertThing("não-uuid", "123.456.789-09")))
		.catch((reason: unknown) => reason);
	expect(error).toBeInstanceOf(DatabaseError);
	expect(JSON.stringify(error) + String(error)).not.toContain("123.456");
});

test("migrar depois de restaurar um backup devolve as filas ao servidor", async () => {
	const restored = await createTestDatabase([fixture("good")]);
	try {
		await restored.asOwner("create table pgboss.job (id int)");
		await restored.asOwner("alter schema pgboss owner to current_user");
		await migrateModules({
			ownerUrl: restored.ownerUrl,
			modules: [fixture("good")],
		});
		await restored.pool.query("alter table pgboss.job add column ok boolean");
	} finally {
		await restored.close();
	}
});
