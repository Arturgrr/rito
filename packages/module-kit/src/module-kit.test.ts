import { expect, test } from "vitest";
import { z } from "zod";
import {
	AppError,
	addDays,
	assertHuman,
	assertNotAgent,
	CircuitBreaker,
	createHttpApp,
	daysBetween,
	defineAgentTool,
	errorResponses,
	hideTaxIds,
	systemContext,
	today,
	weekday,
} from "./index.ts";
import { asAgent, testContext } from "./testing.ts";

test("ação crítica recusa agente e rotina automática", () => {
	const user = testContext();
	expect(() => assertHuman(user, "x")).not.toThrow();
	expect(() => assertHuman(asAgent(user), "x")).toThrow(AppError);
	expect(() => assertHuman(systemContext(user.tenantId, "j"), "x")).toThrow(
		AppError,
	);
	expect(() => assertNotAgent(asAgent(user), "x")).toThrow(AppError);
	expect(() =>
		assertNotAgent(systemContext(user.tenantId, "j"), "x"),
	).not.toThrow();
});

test("datas civis não dependem do fuso do servidor", () => {
	expect(today(new Date("2026-12-28T01:30:00Z"))).toBe("2026-12-27");
	expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
	expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
	expect(weekday("2026-12-27")).toBe(0);
	expect(daysBetween("2026-12-20", "2027-01-20")).toBe(31);
});

test("disjuntor abre depois de falhas seguidas e fecha após o descanso", async () => {
	let now = 0;
	const breaker = new CircuitBreaker({
		service: "DJEN",
		threshold: 2,
		cooldownMs: 100,
		now: () => now,
	});
	const fail = () => breaker.run(() => Promise.reject(new Error("caiu")));
	await expect(fail()).rejects.toThrow("caiu");
	await expect(fail()).rejects.toThrow("caiu");
	await expect(fail()).rejects.toThrow("fora do ar");
	now = 101;
	await expect(breaker.run(async () => "ok")).resolves.toBe("ok");
});

test("ferramenta de agente valida a entrada", () => {
	const tool = defineAgentTool({
		name: "t",
		title: "t",
		description: "t",
		effect: "read",
		input: z.object({ id: z.uuid() }),
		run: async (_ctx, { id }) => id,
	});
	expect(() => tool.run(testContext(), { id: "não é uuid" })).toThrow();
});

test("erros da API têm formato único e erro interno não vaza detalhe", async () => {
	const app = createHttpApp();
	app.get(
		"/numero",
		{
			schema: {
				querystring: z.object({ n: z.coerce.number() }),
				response: { 200: z.object({ n: z.number() }), ...errorResponses },
			},
		},
		async (request) => ({ n: request.query.n }),
	);
	app.get("/quebra", async () => {
		throw new Error("senha do banco: 123");
	});
	const invalid = await app.inject("/numero?n=abc");
	expect(invalid.statusCode).toBe(400);
	expect(invalid.json().code).toBe("invalid_input");
	const broken = await app.inject("/quebra");
	expect(broken.statusCode).toBe(500);
	expect(broken.body).not.toContain("123");
	expect((await app.inject("/nada")).json().code).toBe("not_found");
});

test("CPF e CNPJ somem do texto livre, número de processo fica", () => {
	const hide = (text: string) => hideTaxIds(text, "*");
	expect(hide("CPF 123.456.789-09, réu")).toBe("CPF *, réu");
	expect(hide("CPF nº 12345678909.")).toBe("CPF nº *.");
	expect(hide("CNPJ 12.345.678/0001-95")).toBe("CNPJ *");
	expect(hide("CNPJ 12.ABC.345/01DE-35")).toBe("CNPJ *");
	expect(hide("CNPJ 12345678000195")).toBe("CNPJ *");
	expect(hide("CPF 123.456.789 – 09")).toBe("CPF *");
	expect(hide("CNPJ 12.345.678 / 0001 - 95")).toBe("CNPJ *");
	const cnj = "Processo 5001234-56.2026.8.13.0024 ou 50012345620268130024";
	expect(hide(cnj)).toBe(cnj);
	expect(hide("R$ 1.234.567,89 em 27/12/2026")).toBe(
		"R$ 1.234.567,89 em 27/12/2026",
	);
});
