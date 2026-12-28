import { randomUUID } from "node:crypto";
import { createModuleTestApp, testContext } from "@rito/module-kit/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
	type CasesTestBed,
	CNJ,
	createCasesTestBed,
} from "../../testing/cases-test-bed.ts";

let bed: CasesTestBed;
beforeAll(async () => {
	bed = await createCasesTestBed();
});
afterAll(() => bed?.close());

test("rotas: caminho completo do caso", async () => {
	const ctx = testContext();
	const app = await createModuleTestApp(bed.routes, () => ctx);
	const clientId = await bed.addClient(ctx, "Conceição");
	const created = await app.inject({
		method: "POST",
		url: "/",
		payload: {
			title: "Horas extras",
			area: "labor",
			clientIds: [clientId],
			urgencyNotes: "",
		},
	});
	expect(created.statusCode).toBe(201);
	const { id } = created.json();
	expect(created.json()).toMatchObject({
		urgencyNotes: null,
		agentAccess: "default",
	});

	const registered = await app.inject({
		method: "POST",
		url: `/${id}/proceedings`,
		payload: { cnjNumber: CNJ, instance: "first" },
	});
	expect(registered.statusCode).toBe(201);
	const proceedingUrl = `/proceedings/${registered.json().id}`;
	const sealed = await app.inject({
		method: "PATCH",
		url: proceedingUrl,
		payload: { sealed: true },
	});
	expect(sealed.json()).toMatchObject({ sealed: true, instance: "first" });
	expect(
		(
			await app.inject({
				method: "POST",
				url: `${proceedingUrl}/movements`,
				payload: {
					occurredAt: "2026-03-10T09:00:00-03:00",
					title: "Audiência",
				},
			})
		).statusCode,
	).toBe(204);
	expect((await app.inject(`${proceedingUrl}/movements`)).json()).toMatchObject(
		{ total: 1, items: [{ source: "manual" }] },
	);
	expect(
		(
			await app.inject({
				method: "POST",
				url: `/${id}/notes`,
				payload: { body: "Ligar para a cliente" },
			})
		).statusCode,
	).toBe(201);
	expect((await app.inject(`/${id}/timeline`)).json()).toMatchObject({
		total: 2,
		items: [{ kind: "note" }, { kind: "movement", title: "Audiência" }],
	});
	const released = await app.inject({
		method: "PUT",
		url: `/${id}/agent-access`,
		payload: { allowed: true },
	});
	expect(released.json()).toMatchObject({
		agentAccess: "released",
		visibleToAgents: true,
	});
	const patched = await app.inject({
		method: "PATCH",
		url: `/${id}`,
		payload: { status: "suspended" },
	});
	expect(patched.json()).toMatchObject({
		status: "suspended",
		title: "Horas extras",
		clientIds: [clientId],
	});
	for (const [action, status] of [
		["close", "closed"],
		["reopen", "active"],
	]) {
		const response = await app.inject({
			method: "POST",
			url: `/${id}/${action}`,
		});
		expect(response.json()).toMatchObject({ status });
	}
	expect(
		(await app.inject(`/?q=horas&clientId=${clientId}`)).json(),
	).toMatchObject({
		total: 1,
		items: [{ id, clients: [{ name: "Conceição" }] }],
	});
	expect((await app.inject(`/${id}`)).statusCode).toBe(200);
});

test("rotas: move e remove processo cadastrado errado", async () => {
	const ctx = testContext();
	const app = await createModuleTestApp(bed.routes, () => ctx);
	const { proceedingId } = await bed.caseWithProceeding(ctx);
	const right = await bed.openCase(ctx, "Caso certo");
	const url = `/proceedings/${proceedingId}`;
	const move = (caseId: string) =>
		app.inject({ method: "POST", url: `${url}/move`, payload: { caseId } });
	expect((await move("x")).statusCode).toBe(400);
	expect((await move(right.id)).json()).toMatchObject({ caseId: right.id });
	expect((await app.inject({ method: "DELETE", url })).statusCode).toBe(204);
	expect((await app.inject({ method: "DELETE", url })).statusCode).toBe(404);
});

test("rotas: entrada inválida devolve 400 com o campo", async () => {
	const ctx = testContext();
	const app = await createModuleTestApp(bed.routes, () => ctx);
	const { id } = await bed.openCase(ctx);
	const post = (url: string, payload: Record<string, unknown>) =>
		app.inject({ method: "POST", url, payload });

	expect((await post("/", { title: "Caso", area: "x" })).statusCode).toBe(400);
	expect(
		(await post("/", { title: "Caso", area: "civil", status: "closed" }))
			.statusCode,
	).toBe(400);
	const wrong = await post(`/${id}/proceedings`, {
		cnjNumber: "0000832-36.2018.4.01.3202",
	});
	expect(wrong.statusCode).toBe(400);
	expect(wrong.json()).toMatchObject({
		code: "invalid_input",
		details: { fields: [{ path: "/cnjNumber" }] },
	});
	expect((await app.inject(`/${randomUUID()}`)).statusCode).toBe(404);
});
