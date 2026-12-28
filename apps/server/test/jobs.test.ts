import { oabRegistrationAdded } from "@rito/contracts";
import { subscribe } from "@rito/module-kit";
import { afterEach, expect, test, vi } from "vitest";
import { signInOwner, startServer, type TestServer } from "./harness.ts";

let server: TestServer;
afterEach(() => server?.close());

test("evento gravado por um módulo chega ao assinante, e a falha é tentada de novo", async () => {
	const received: string[] = [];
	let failures = 1;
	const listener = {
		name: "identity",
		api: {},
		subscriptions: [
			subscribe(oabRegistrationAdded, "test-listener", async (ctx, event) => {
				if (failures-- > 0) throw new Error("falha passageira");
				expect(ctx.tenantId).toBe(event.tenantId);
				received.push(event.payload.number);
			}),
		],
	};
	server = await startServer();
	await server.jobs.start([listener], () =>
		server.identity.api.listActiveTenants(),
	);
	const { browser } = await signInOwner(server.app);
	await browser.request("POST", "/api/v1/identity/oab-registrations", {
		lawyerName: "Maria Teste",
		number: "98765",
		state: "MG",
	});
	await vi.waitFor(() => expect(received).toEqual(["98765"]), {
		timeout: 25_000,
		interval: 200,
	});
}, 30_000);

test("trabalho que esgotou as tentativas aparece e pode ser refeito", async () => {
	let broken = true;
	const received: string[] = [];
	const listener = {
		name: "identity",
		api: {},
		subscriptions: [
			subscribe(oabRegistrationAdded, "test-listener", async (_ctx, event) => {
				if (broken) throw new Error("quebrado");
				received.push(event.payload.number);
			}),
		],
	};
	server = await startServer();
	await server.jobs.start([listener], () =>
		server.identity.api.listActiveTenants(),
	);
	const { browser } = await signInOwner(server.app);
	await browser.request("POST", "/api/v1/identity/oab-registrations", {
		lawyerName: "Maria Teste",
		number: "98765",
		state: "MG",
	});
	// Em vez de esperar horas de novas tentativas, esgota todas de uma vez.
	await vi.waitFor(
		async () => {
			const failed = await server.database.asOwner(
				`update pgboss.job set state = 'failed', completed_on = now()
				  where name = 'event.identity.test-listener' and state = 'retry' returning 1`,
			);
			expect(failed).toHaveLength(1);
		},
		{ timeout: 15_000, interval: 200 },
	);
	const url = "/api/v1/system/failed-tasks";
	expect((await browser.request("GET", url)).json()).toMatchObject([
		{ module: "identity", task: "test-listener" },
	]);
	broken = false;
	const retried = await browser.request("POST", `${url}/retry`);
	expect(retried.json()).toEqual({ retried: 1 });
	await vi.waitFor(() => expect(received).toEqual(["98765"]), {
		timeout: 15_000,
		interval: 200,
	});
	expect((await browser.request("GET", url)).json()).toEqual([]);
}, 40_000);

test("muitos eventos de uma vez não esperam um intervalo cada", async () => {
	let count = 0;
	const listener = {
		name: "identity",
		api: {},
		subscriptions: [
			subscribe(oabRegistrationAdded, "test-listener", async () => {
				count += 1;
			}),
		],
	};
	server = await startServer();
	await server.jobs.start([listener], () =>
		server.identity.api.listActiveTenants(),
	);
	const { browser } = await signInOwner(server.app);
	for (let number = 1; number <= 30; number += 1) {
		await browser.request("POST", "/api/v1/identity/oab-registrations", {
			lawyerName: "Maria Teste",
			number: String(20_000 + number),
			state: "MG",
		});
	}
	await vi.waitFor(() => expect(count).toBe(30), {
		timeout: 12_000,
		interval: 100,
	});
}, 30_000);
