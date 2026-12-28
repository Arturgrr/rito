import { fileURLToPath } from "node:url";
import {
	createTestDatabase,
	deliverEvents,
	type TestDatabase,
} from "@rito/db/testing";
import {
	auditEntryRecorded,
	type EventEnvelope,
	type RequestContext,
	type Subscription,
	systemContext,
} from "@rito/module-kit";
import {
	asAgent,
	createModuleTestApp,
	testContext,
} from "@rito/module-kit/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { eventSubscriptions } from "../../events/subscriptions.ts";
import { auditRoutes } from "../../http/routes/audit.ts";
import { identityDatabase } from "../../index.ts";
import { createAuditUseCases } from "./index.ts";

let database: TestDatabase;
let instance: { subscriptions: readonly Subscription[] };
let app: Awaited<ReturnType<typeof createModuleTestApp>>;
let current: RequestContext;

beforeAll(async () => {
	database = await createTestDatabase([
		{
			database: identityDatabase,
			migrationsFolder: fileURLToPath(
				new URL("../../../migrations", import.meta.url),
			),
		},
	]);
	const useCases = createAuditUseCases({ db: database.forModule("identity") });
	instance = { subscriptions: eventSubscriptions(useCases.recordAuditEntry) };
	app = await createModuleTestApp(auditRoutes(useCases), () => current);
});
afterAll(async () => {
	await app?.close();
	await database?.close();
});

let sequence = 0;
function envelope(
	ctx: RequestContext,
	overrides: { occurredAt?: string; entityId?: string } = {},
): EventEnvelope {
	sequence += 1;
	return {
		id: `0197f3f0-0000-7000-8000-${String(sequence).padStart(12, "0")}`,
		name: auditEntryRecorded.name,
		tenantId: ctx.tenantId,
		occurredAt: overrides.occurredAt ?? "2026-03-10T15:00:00.000Z",
		actor: ctx.actor,
		payload: {
			module: "deadlines",
			action: "deadline.completed",
			entityType: "deadline",
			entityId: overrides.entityId ?? "d-1",
			summary: "Prazo cumprido.",
			requestId: ctx.requestId,
		},
	};
}

async function deliver(event: EventEnvelope) {
	const ctx = systemContext(event.tenantId, "store-entry");
	for (const subscription of instance.subscriptions) {
		await subscription.handle(ctx, event);
	}
}

async function list(ctx: RequestContext, query = "") {
	current = ctx;
	const response = await app.inject(`/entries${query}`);
	return { status: response.statusCode, body: response.json() };
}

test("a ação auditada em um módulo chega à trilha com o autor real", async () => {
	const ctx = asAgent(testContext());
	// Quem publica é outro módulo; aqui o evento entra direto na caixa de saída que o teste tem.
	await database.asOwner(
		"insert into identity.outbox (tenant_id, name, payload, actor) values ($1, $2, $3, $4)",
		[
			ctx.tenantId,
			auditEntryRecorded.name,
			{
				module: "documents",
				action: "note.created",
				entityType: "note",
				entityId: null,
				summary: "Nota criada.",
				requestId: ctx.requestId,
			},
			ctx.actor,
		],
	);
	await deliverEvents(database, "identity", instance.subscriptions);

	const { body } = await list(testContext({ tenantId: ctx.tenantId }));
	expect(body.items).toMatchObject([
		{
			module: "documents",
			action: "note.created",
			entityId: null,
			actorKind: "agent",
			agentClientId: "test-client",
			requestId: ctx.requestId,
		},
	]);
});

test("o mesmo evento entregue de novo, até ao mesmo tempo, não duplica a trilha", async () => {
	const ctx = testContext();
	const event = envelope(ctx);
	await Promise.all([deliver(event), deliver(event)]);
	await deliver(event);
	expect((await list(ctx)).body.total).toBe(1);
});

test("nem o módulo nem o dono do banco conseguem alterar ou apagar a trilha", async () => {
	const ctx = testContext();
	await deliver(envelope(ctx));
	for (const statement of [
		"update identity.audit_entries set summary = 'outra coisa'",
		"delete from identity.audit_entries",
		"truncate identity.audit_entries",
	]) {
		await expect(database.asOwner(statement)).rejects.toThrow(/imutável/);
	}
	// O papel do módulo tem GRANT de update e delete, reaplicado a cada migração: só o gatilho segura.
	const client = await database.pool.connect();
	try {
		for (const statement of [
			"update identity.audit_entries set summary = 'outra coisa'",
			"delete from identity.audit_entries",
		]) {
			await client.query("begin");
			await client.query("set local role rito_mod_identity");
			await client.query(
				"select set_config('app.tenant_id', $1, true), set_config('app.actor_kind', 'user', true)",
				[ctx.tenantId],
			);
			await expect(client.query(statement)).rejects.toThrow(/imutável/);
			await client.query("rollback");
		}
	} finally {
		client.release();
	}
	expect((await list(ctx)).body.items[0].summary).toBe("Prazo cumprido.");
});

test("um escritório não vê a trilha de outro", async () => {
	await deliver(envelope(testContext()));
	expect((await list(testContext())).body).toMatchObject({
		items: [],
		total: 0,
	});
});

test("só dono e administrador leem a trilha; agente de IA nunca", async () => {
	const owner = testContext();
	const as = (role: "admin" | "member") =>
		testContext({
			tenantId: owner.tenantId,
			actor: { kind: "user", userId: crypto.randomUUID(), role },
		});
	expect((await list(as("admin"))).status).toBe(200);
	expect(await list(as("member"))).toMatchObject({
		status: 403,
		body: { code: "forbidden" },
	});
	expect(await list(asAgent(owner))).toMatchObject({
		status: 403,
		body: { code: "human_required" },
	});
});

test("filtra por período no dia de São Paulo, autor e registro", async () => {
	const user = testContext();
	const agent = asAgent(user);
	const robot = systemContext(user.tenantId, "djen");
	// 02:59Z de 1º de abril ainda é 31 de março em São Paulo; 03:00Z já é abril.
	await deliver(
		envelope(user, { occurredAt: "2026-04-01T02:59:59.000Z", entityId: "mar" }),
	);
	await deliver(
		envelope(agent, {
			occurredAt: "2026-04-01T03:00:00.000Z",
			entityId: "abr",
		}),
	);
	await deliver(
		envelope(robot, {
			occurredAt: "2026-04-02T12:00:00.000Z",
			entityId: "robo",
		}),
	);
	const ids = async (query: string) =>
		(await list(user, query)).body.items.map(
			(item: { entityId: string }) => item.entityId,
		);

	expect(await ids("")).toEqual(["robo", "abr", "mar"]);
	expect(await ids("?to=2026-03-31")).toEqual(["mar"]);
	expect(await ids("?from=2026-04-01&to=2026-04-01")).toEqual(["abr"]);
	expect(await ids("?actorKind=agent")).toEqual(["abr"]);
	expect(await ids("?actorKind=system")).toEqual(["robo"]);
	const { userId } = user.actor as { userId: string };
	expect(await ids(`?actorUserId=${userId}`)).toEqual(["abr", "mar"]);
	expect(await ids("?entityType=deadline&entityId=mar")).toEqual(["mar"]);
	expect(await ids("?module=finance")).toEqual([]);
	expect((await list(user, "?pageSize=1&page=2")).body).toMatchObject({
		items: [{ entityId: "abr" }],
		total: 3,
	});
});
