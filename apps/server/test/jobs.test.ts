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
