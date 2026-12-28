import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { CaseSummary, CasesApi, ClientsApi } from "@rito/contracts";
import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import { notFound, type RequestContext, systemContext } from "@rito/module-kit";
import {
	asAgent,
	createModuleTestApp,
	recordingJobQueue,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { financeTools } from "./agent-tools.ts";
import { createFinanceService } from "./core/finance-service.ts";
import { financeRoutes } from "./http/routes.ts";
import { financeModule } from "./index.ts";

const unused = () => Promise.reject(new Error("não usado pelo financeiro"));
const clientNames = new Map<string, string>();
const knownCases = new Map<string, CaseSummary>();
const sealedIds = new Set<string>();
let othersDown = false;

const clients: ClientsApi = {
	async getByIds(_ctx, ids) {
		if (othersDown) throw new Error("clients fora do ar");
		return ids.flatMap((id) => {
			const name = clientNames.get(id);
			if (!name) return [];
			return {
				id,
				name,
				kind: "person" as const,
				maskedDocument: null,
				archived: false,
			};
		});
	},
	async require(ctx, id) {
		const [found] = await clients.getByIds(ctx, [id]);
		if (!found) throw notFound("Cliente");
		return found;
	},
	getQualification: unused,
	search: unused,
};
/** O caso em `sealedIds` some para o agente, como manda o contrato. */
const cases: CasesApi = {
	async getByIds(ctx, ids) {
		if (othersDown) throw new Error("cases fora do ar");
		return ids.flatMap((id) => {
			const hidden = ctx.actor.kind === "agent" && sealedIds.has(id);
			return hidden ? [] : (knownCases.get(id) ?? []);
		});
	},
	async require(ctx, id) {
		const [found] = await cases.getByIds(ctx, [id]);
		if (!found) throw notFound("Caso");
		return found;
	},
	search: unused,
	listByClient: unused,
	findProceedingByCnj: unused,
	listMonitoredProceedings: unused,
	markProceedingSealed: unused,
	appendMovements: unused,
};

function addClient(name = "Cliente de teste") {
	const id = randomUUID();
	clientNames.set(id, name);
	return id;
}
function addCase(clientId: string, title: string, sealed = false) {
	const id = randomUUID();
	knownCases.set(id, {
		id,
		title,
		area: "civil",
		status: "active",
		clientIds: [clientId],
		proceedings: [],
	});
	if (sealed) sealedIds.add(id);
	return id;
}

let database: TestDatabase;
let service: ReturnType<typeof createFinanceService>;
let app: Awaited<ReturnType<typeof createModuleTestApp>>;
let ctx: RequestContext;
let clientId: string;
let now: Date;
const routes: string[] = [];

beforeAll(async () => {
	database = await createTestDatabase([
		{
			database: financeModule.database,
			migrationsFolder: fileURLToPath(
				new URL("../migrations", import.meta.url),
			),
		},
	]);
	service = createFinanceService({
		db: database.forModule("finance"),
		clients,
		cases,
		logger: silentLogger,
		now: () => now,
	});
	app = await createModuleTestApp(
		{
			api: service.installments.api,
			routes: async (instance, options) => {
				instance.addHook("onRoute", ({ method, url }) => {
					if (method !== "HEAD") routes.push(`${method} ${url}`);
				});
				await financeRoutes(service)(instance, options);
			},
		},
		() => ctx,
	);
});
afterAll(async () => {
	await app?.close();
	await database?.close();
});
beforeEach(() => {
	ctx = testContext();
	clientId = addClient();
	othersDown = false;
	// Meio-dia de 15 de março de 2026 em São Paulo.
	now = new Date("2026-03-15T15:00:00Z");
});

async function call(
	method: "GET" | "POST" | "PATCH",
	url: string,
	payload?: Record<string, unknown>,
) {
	const response = await app.inject({ method, url, payload });
	return { status: response.statusCode, body: response.json() };
}

async function agree(
	terms: Record<string, unknown>,
	overrides: Record<string, unknown> = {},
) {
	const { status, body } = await call("POST", "/agreements", {
		idempotencyKey: randomUUID(),
		clientId,
		description: "Ação de cobrança",
		terms,
		...overrides,
	});
	expect(status, JSON.stringify(body)).toBe(201);
	return body;
}
const fixed = (amountCents: number, dueOn = "2026-03-20") => ({
	kind: "fixed",
	amountCents,
	dueOn,
});
const pay = (
	installmentId: string,
	amountCents: number,
	receivedOn = "2026-03-15",
	idempotencyKey: string = randomUUID(),
) =>
	call("POST", `/installments/${installmentId}/payments`, {
		idempotencyKey,
		amountCents,
		receivedOn,
		method: "pix",
	});
const summary = async (month: string) =>
	(await call("GET", `/summary?month=${month}`)).body;
function tool(name: string) {
	const found = financeTools(service).find((item) => item.name === name);
	if (!found) throw new Error(`ferramenta ${name} não existe`);
	return found;
}

test("contrato parcelado soma exatamente o total e vence todo mês", async () => {
	const caseId = addCase(clientId, "Cobrança");
	const created = await agree(
		{
			kind: "installments",
			amountCents: 100_000,
			count: 3,
			firstDueOn: "2026-01-31",
		},
		{ caseId },
	);
	expect(created).toMatchObject({
		kind: "installments",
		clientName: "Cliente de teste",
		caseTitle: "Cobrança",
		installments: [
			{
				amountCents: 33_334,
				dueOn: "2026-01-31",
				description: "Ação de cobrança (1/3)",
				status: "overdue",
			},
			{ amountCents: 33_333, dueOn: "2026-02-28", status: "overdue" },
			{ amountCents: 33_333, dueOn: "2026-03-31", status: "open" },
		],
	});
	const events = (await database.pendingEvents("finance")).filter(
		(event) => event.tenantId === ctx.tenantId,
	);
	expect(events).toMatchObject([
		{
			name: "audit.entry_recorded",
			payload: {
				action: "agreement.created",
				summary: "Contrato de honorários criado: R$ 1.000,00 em 3 parcelas.",
			},
		},
	]);
});

test("recusa valor quebrado, zero, gigante, caso de outro cliente e ano digitado errado", async () => {
	const attempt = async (
		terms: Record<string, unknown>,
		overrides: Record<string, unknown> = {},
	) =>
		(
			await call("POST", "/agreements", {
				idempotencyKey: randomUUID(),
				clientId,
				description: "Contrato",
				terms,
				...overrides,
			})
		).status;
	expect(await attempt(fixed(10.5))).toBe(400);
	expect(await attempt(fixed(0))).toBe(400);
	expect(await attempt(fixed(100_000_000_001))).toBe(400);
	expect(await attempt(fixed(100, "2206-03-20"))).toBe(400);
	expect(
		await attempt({
			kind: "installments",
			amountCents: 2,
			count: 3,
			firstDueOn: "2026-04-01",
		}),
	).toBe(400);
	expect(await attempt(fixed(100), { clientId: randomUUID() })).toBe(404);
	expect(
		await attempt(fixed(100), { caseId: addCase(addClient(), "De outro") }),
	).toBe(422);
});

test("pagamento parcial, quitação e estorno mantêm o saldo exato", async () => {
	const { id, installments } = await agree(fixed(100_001));
	const target = installments[0].id;

	const partial = await pay(target, 40_000, "2026-03-10");
	expect(partial).toMatchObject({
		status: 201,
		body: {
			payment: { amountCents: 40_000, reversedAt: null },
			installment: {
				paidCents: 40_000,
				openCents: 60_001,
				paidOn: null,
				status: "open",
			},
		},
	});
	const over = await pay(target, 60_002);
	expect(over.status).toBe(422);
	expect(over.body.message).toContain("R$ 600,01");

	const settled = await pay(target, 60_001, "2026-03-02");
	// Quitada no dia do último dinheiro que entrou, não no da última digitação.
	expect(settled.body.installment).toMatchObject({
		openCents: 0,
		paidOn: "2026-03-10",
		status: "paid",
	});
	expect((await pay(target, 1)).status).toBe(409);

	const detail = (await call("GET", `/agreements/${id}`)).body;
	const first = detail.installments[0].payments.find(
		(payment: { amountCents: number }) => payment.amountCents === 40_000,
	);
	const reversed = await call("POST", `/payments/${first.id}/reverse`, {
		reason: "Pix devolvido",
	});
	expect(reversed.body).toMatchObject({
		paidCents: 60_001,
		openCents: 40_000,
		paidOn: null,
		status: "open",
	});
	expect(
		(
			await call("POST", `/payments/${first.id}/reverse`, {
				reason: "de novo",
			})
		).status,
	).toBe(409);

	// O estornado continua visível, com o motivo, e sai do total recebido.
	const listed = (await call("GET", "/payments")).body;
	expect(listed.total).toBe(2);
	expect(listed.items).toContainEqual(
		expect.objectContaining({ id: first.id, reversalReason: "Pix devolvido" }),
	);
	expect((await summary("2026-03")).receivedCents).toBe(60_001);
});

test("pagamentos ao mesmo tempo nunca passam do valor da parcela", async () => {
	const { installments } = await agree(fixed(10_000));
	const target = installments[0].id;
	const results = await Promise.all(
		Array.from({ length: 8 }, () => pay(target, 3_000)),
	);
	expect(results.filter(({ status }) => status === 201)).toHaveLength(3);
	expect(results.filter(({ status }) => status === 422)).toHaveLength(5);
	const [row] = await database.asOwner<{ paid: string; sum: string }>(
		`select i.paid_cents as paid, (select sum(amount_cents) from finance.payments p
		   where p.installment_id = i.id and p.reversed_at is null) as sum
		   from finance.installments i where i.id = $1`,
		[target],
	);
	expect(row).toEqual({ paid: "9000", sum: "9000" });
});

test("estornar duas vezes ao mesmo tempo só desconta uma", async () => {
	const { id, installments } = await agree(fixed(10_000));
	await pay(installments[0].id, 4_000);
	await pay(installments[0].id, 6_000);
	const detail = (await call("GET", `/agreements/${id}`)).body;
	const paymentId = detail.installments[0].payments[0].id;
	const results = await Promise.all(
		[1, 2, 3].map(() =>
			call("POST", `/payments/${paymentId}/reverse`, { reason: "engano" }),
		),
	);
	expect(results.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
	const after = (await call("GET", `/agreements/${id}`)).body.installments[0];
	expect(after.paidCents + after.openCents).toBe(10_000);
	expect(after.paidCents).toBe(
		10_000 - detail.installments[0].payments[0].amountCents,
	);
});

test("o banco também recusa parcela paga além do valor", async () => {
	const { installments } = await agree(fixed(100));
	await expect(
		database.asOwner(
			"update finance.installments set paid_cents = 101 where id = $1",
			[installments[0].id],
		),
	).rejects.toThrow(/installments_paid/);
	await expect(
		database.asOwner(
			`insert into finance.agreements (tenant_id, client_id, kind, description)
			 values ($1, $2, 'success_fee', 'sem percentual')`,
			[ctx.tenantId, clientId],
		),
	).rejects.toThrow(/agreements_terms_ck/);
});

test("pagamento e despesa no futuro são recusados pelo dia de São Paulo", async () => {
	const { installments } = await agree(fixed(1_000));
	// 23:30 de 31 de março em São Paulo já é 1º de abril em UTC.
	now = new Date("2026-04-01T02:30:00Z");
	expect((await pay(installments[0].id, 100, "2026-04-01")).status).toBe(400);
	expect((await pay(installments[0].id, 100, "2026-03-31")).status).toBe(201);
	expect((await call("GET", "/summary")).body).toMatchObject({
		month: "2026-03",
		receivedCents: 100,
	});
	now = new Date("2026-04-01T03:00:00Z");
	expect((await pay(installments[0].id, 100, "2026-04-01")).status).toBe(201);
	expect((await call("GET", "/summary")).body).toMatchObject({
		month: "2026-04",
		receivedCents: 100,
	});
});

test("parcela vence hoje e só atrasa depois da meia-noite de São Paulo", async () => {
	await agree(fixed(5_000, "2026-03-31"));
	const overdue = async () =>
		(await call("GET", "/installments?status=overdue")).body.total;
	now = new Date("2026-04-01T02:59:59Z");
	expect(await overdue()).toBe(0);
	expect((await summary("2026-03")).overdueCents).toBe(0);
	now = new Date("2026-04-01T03:00:00Z");
	expect(await overdue()).toBe(1);
	expect((await summary("2026-03")).overdueCents).toBe(5_000);
	// O atraso de março segue aparecendo no resumo de abril.
	expect(await summary("2026-04")).toMatchObject({
		expectedCents: 0,
		overdueCents: 5_000,
	});
});

test("resumo do mês soma recebido, previsto, atrasado e despesas", async () => {
	const jan = await agree(fixed(10_000, "2026-01-10"));
	const mar = await agree(fixed(20_000, "2026-03-31"));
	await agree(fixed(70_000, "2026-04-01"));
	const cancelled = await agree(fixed(30_000, "2026-03-05"));
	await pay(jan.installments[0].id, 4_000, "2026-03-01");
	await pay(mar.installments[0].id, 20_000, "2026-02-28");
	await pay(cancelled.installments[0].id, 1_000, "2026-03-05");
	await call("POST", `/installments/${cancelled.installments[0].id}/cancel`, {
		reason: "Acordo com o cliente",
	});
	const spend = (amountCents: number, extra: Record<string, unknown> = {}) =>
		call("POST", "/expenses", {
			idempotencyKey: randomUUID(),
			description: "Custas",
			amountCents,
			spentOn: "2026-03-14",
			...extra,
		});
	await spend(1_234);
	await spend(5_000, { clientId, reimbursable: true });
	const wrong = await spend(999_999);
	await call("POST", `/expenses/${wrong.body.id}/cancel`, {
		reason: "Lançada errada",
	});

	expect(await summary("2026-03")).toEqual({
		month: "2026-03",
		receivedCents: 5_000,
		expectedCents: 21_000,
		overdueCents: 6_000,
		expensesCents: 6_234,
		reimbursableExpensesCents: 5_000,
	});
	expect((await summary("2026-02")).receivedCents).toBe(20_000);
	expect((await call("GET", "/summary?month=2026-13")).status).toBe(400);
});

test("êxito calcula o percentual sobre o valor obtido", async () => {
	const { id, installments } = await agree({
		kind: "success_fee",
		successFeeBps: 3_333,
	});
	expect(installments).toEqual([]);
	const charge = (baseCents: number) =>
		call("POST", `/agreements/${id}/success-fee`, {
			idempotencyKey: randomUUID(),
			baseCents,
			dueOn: "2026-04-10",
		});
	await charge(1_000_001);
	const { body } = await charge(100);
	expect(body.installments).toMatchObject([
		{
			number: 1,
			amountCents: 333_300,
			description: "Ação de cobrança (33,33% de R$ 10.000,01)",
		},
		{ number: 2, amountCents: 33 },
	]);
	expect((await charge(1)).status).toBe(422);
	const other = await agree(fixed(100));
	expect(
		(
			await call("POST", `/agreements/${other.id}/success-fee`, {
				idempotencyKey: randomUUID(),
				baseCents: 100,
				dueOn: "2026-04-10",
			})
		).status,
	).toBe(422);
});

test("contrato mensal mantém um ano de parcelas à frente sem duplicar", async () => {
	const { id, installments } = await agree({
		kind: "monthly",
		amountCents: 50_000,
		firstDueOn: "2026-01-31",
	});
	expect(installments).toHaveLength(14);
	expect(installments.at(-1)).toMatchObject({
		dueOn: "2027-02-28",
		description: "Ação de cobrança (02/2027)",
	});

	await call("POST", `/installments/${installments[5].id}/cancel`, {
		reason: "Mês cortesia",
	});
	now = new Date("2026-05-01T12:00:00Z");
	const system = systemContext(ctx.tenantId, "extend-monthly-agreements");
	await Promise.all([
		service.agreements.extendMonthly(system),
		service.agreements.extendMonthly(system),
	]);
	const after = (await call("GET", `/agreements/${id}`)).body.installments;
	expect(after).toHaveLength(16);
	expect(after[5].status).toBe("cancelled");
	expect(new Set(after.map((item: { dueOn: string }) => item.dueOn)).size).toBe(
		16,
	);
});

test("encerrar mantém devido o que venceu e cancela só o que viria depois", async () => {
	const { id, installments } = await agree({
		kind: "monthly",
		amountCents: 50_000,
		firstDueOn: "2026-01-10",
	});
	await pay(installments[4].id, 50_000);
	const { body } = await call("POST", `/agreements/${id}/close`, {
		endsOn: "2026-04-10",
	});
	expect(body).toMatchObject({ status: "closed", endsOn: "2026-04-10" });
	expect(
		body.installments
			.slice(0, 7)
			.map((item: { status: string }) => item.status),
	).toEqual([
		"overdue",
		"overdue",
		"overdue",
		"open",
		"paid",
		"cancelled",
		"cancelled",
	]);
	expect(
		(await call("POST", `/agreements/${id}/close`, { endsOn: "2026-04-10" }))
			.status,
	).toBe(409);
	now = new Date("2026-08-01T12:00:00Z");
	await service.agreements.extendMonthly(systemContext(ctx.tenantId, "rotina"));
	expect(
		(await call("GET", `/agreements/${id}`)).body.installments,
	).toHaveLength(body.installments.length);
});

test("lista de contratos mostra pago, em aberto e atrasado", async () => {
	const { id, installments } = await agree({
		kind: "installments",
		amountCents: 30_000,
		count: 3,
		firstDueOn: "2026-02-10",
	});
	await pay(installments[0].id, 2_500);
	await call("POST", `/installments/${installments[2].id}/cancel`, {
		reason: "Desconto",
	});
	await agree({ kind: "success_fee", successFeeBps: 1_000 });
	const { body } = await call("GET", "/agreements");
	expect(body).toMatchObject({
		total: 2,
		items: [
			{ kind: "success_fee", paidCents: 0, openCents: 0 },
			{ id, paidCents: 2_500, openCents: 17_500, overdueCents: 17_500 },
		],
	});
	await call("PATCH", `/agreements/${id}`, { description: "Novo nome" });
	expect(
		(await call("GET", "/installments?status=receivable")).body.items,
	).toMatchObject([
		{ description: "Novo nome (1/3)", clientName: "Cliente de teste" },
		{ description: "Novo nome (2/3)" },
	]);
});

test("mudar vencimento só vale para parcela em aberto", async () => {
	const { installments } = await agree(fixed(100, "2026-03-01"));
	const url = `/installments/${installments[0].id}/due-date`;
	expect((await call("POST", url, { dueOn: "2026-05-01" })).body).toMatchObject(
		{ dueOn: "2026-05-01", status: "open" },
	);
	await pay(installments[0].id, 100);
	expect((await call("POST", url, { dueOn: "2026-06-01" })).status).toBe(409);
});

test("despesa reembolsável precisa de cliente e o filtro separa", async () => {
	const base = {
		idempotencyKey: randomUUID(),
		description: "Perito",
		amountCents: 100,
		spentOn: "2026-03-01",
	};
	expect(
		(await call("POST", "/expenses", { ...base, reimbursable: true })).status,
	).toBe(422);
	await call("POST", "/expenses", base);
	await call("POST", "/expenses", {
		...base,
		idempotencyKey: randomUUID(),
		clientId,
		reimbursable: true,
	});
	expect((await call("GET", "/expenses?reimbursable=true")).body).toMatchObject(
		{ total: 1, items: [{ clientId, reimbursable: true }] },
	);
	expect((await call("GET", "/expenses?reimbursable=false")).body.total).toBe(
		1,
	);
});

test("contrato público: parcelas não pagas até a data, com o valor cheio e o já pago", async () => {
	const { installments } = await agree({
		kind: "installments",
		amountCents: 90_000,
		count: 3,
		firstDueOn: "2026-02-20",
	});
	await pay(installments[0].id, 10_000);
	await pay(installments[1].id, 30_000);
	expect(
		await service.installments.api.listReceivables(
			systemContext(ctx.tenantId, "avisos"),
			{ until: "2026-04-19" },
		),
	).toEqual([
		{
			id: installments[0].id,
			clientId,
			caseId: null,
			description: "Ação de cobrança (1/3)",
			amountCents: 30_000,
			paidCents: 10_000,
			dueOn: "2026-02-20",
			paidOn: null,
		},
	]);
});

test("um escritório não vê nem altera o financeiro de outro", async () => {
	const { id, installments } = await agree(fixed(1_000, "2026-03-01"));
	await pay(installments[0].id, 100);
	const paymentId = (await call("GET", "/payments")).body.items[0].id;
	const expense = await call("POST", "/expenses", {
		idempotencyKey: randomUUID(),
		description: "Cópias",
		amountCents: 100,
		spentOn: "2026-03-01",
	});
	ctx = testContext();
	expect((await call("GET", `/agreements/${id}`)).status).toBe(404);
	expect((await pay(installments[0].id, 100)).status).toBe(404);
	for (const url of [
		`/payments/${paymentId}/reverse`,
		`/installments/${installments[0].id}/cancel`,
		`/expenses/${expense.body.id}/cancel`,
	]) {
		expect((await call("POST", url, { reason: "invasão" })).status).toBe(404);
	}
	for (const url of [
		"/agreements",
		"/installments",
		"/payments",
		"/expenses",
	]) {
		expect((await call("GET", url)).body.total).toBe(0);
	}
	expect(await summary("2026-03")).toMatchObject({
		receivedCents: 0,
		overdueCents: 0,
		expensesCents: 0,
	});
});

test("agente e rotina automática não escrevem nada no financeiro", async () => {
	const { id, installments } = await agree(fixed(1_000));
	await pay(installments[0].id, 100);
	const paymentId = (await call("GET", "/payments")).body.items[0].id;
	const expense = await call("POST", "/expenses", {
		idempotencyKey: randomUUID(),
		description: "Cópias",
		amountCents: 100,
		spentOn: "2026-03-01",
	});
	const target = installments[0].id;
	const attempts: ((actor: RequestContext) => Promise<unknown>)[] = [
		(actor) =>
			service.agreements.create(actor, {
				idempotencyKey: randomUUID(),
				clientId,
				caseId: null,
				description: "x",
				notes: null,
				terms: { kind: "fixed", amountCents: 1, dueOn: "2026-03-20" },
			}),
		(actor) => service.agreements.edit(actor, id, { description: "x" }),
		(actor) =>
			service.agreements.chargeSuccessFee(actor, id, {
				idempotencyKey: randomUUID(),
				baseCents: 1,
				dueOn: "2026-03-20",
			}),
		(actor) =>
			service.agreements.close(actor, id, {
				endsOn: "2026-03-20",
				reason: null,
			}),
		(actor) => service.installments.changeDueDate(actor, target, "2026-04-01"),
		(actor) => service.installments.cancel(actor, target, "x"),
		(actor) =>
			service.installments.registerPayment(actor, target, {
				idempotencyKey: randomUUID(),
				amountCents: 1,
				receivedOn: "2026-03-15",
				method: "pix",
				notes: null,
			}),
		(actor) => service.installments.reversePayment(actor, paymentId, "x"),
		(actor) =>
			service.expenses.register(actor, {
				idempotencyKey: randomUUID(),
				description: "x",
				amountCents: 1,
				spentOn: "2026-03-01",
				clientId: null,
				caseId: null,
				reimbursable: false,
			}),
		(actor) => service.expenses.cancel(actor, expense.body.id, "x"),
	];
	const agent = asAgent(ctx);
	for (const actor of [agent, systemContext(ctx.tenantId, "rotina")]) {
		for (const attempt of attempts) {
			await expect(attempt(actor)).rejects.toMatchObject({
				code: "human_required",
			});
		}
	}
	const page = { page: 1, pageSize: 10 };
	for (const read of [
		service.agreements.extendMonthly(agent),
		service.agreements.get(agent, id),
		service.agreements.list(agent, page),
		service.installments.list(agent, page),
		service.installments.listPayments(agent, page),
		service.expenses.list(agent, page),
	]) {
		await expect(read).rejects.toMatchObject({ code: "human_required" });
	}
	expect(
		financeTools(service).map(({ name, effect }) => [name, effect]),
	).toEqual([
		["get_finance_summary", "read"],
		["list_receivables", "read"],
	]);
});

test("o próprio banco recusa inserção de agente em qualquer tabela do financeiro", async () => {
	const { installments } = await agree(fixed(1_000));
	const agent = asAgent(ctx);
	const db = database.forModule("finance");
	const t = ctx.tenantId;
	for (const statement of [
		sql`insert into finance.agreements (tenant_id, client_id, kind, description, amount_cents, first_due_on) values (${t}, ${clientId}, 'fixed', 'x', 1, '2026-01-01')`,
		sql`insert into finance.payments (tenant_id, installment_id, idempotency_key, amount_cents, received_on, method, created_by_user_id) values (${t}, ${installments[0].id}, ${randomUUID()}, 1, '2026-01-01', 'pix', ${clientId})`,
		sql`insert into finance.expenses (tenant_id, description, amount_cents, spent_on, reimbursable) values (${t}, 'x', 1, '2026-01-01', false)`,
		sql`update finance.installments set due_on = '2030-01-01'`,
	]) {
		await expect(
			db.run(agent, ({ tx }) => tx.execute(statement)),
		).rejects.toThrow();
	}
});

test("caso sigiloso não liberado some da lista e dos totais do agente", async () => {
	const sealed = addCase(clientId, "Guarda sigilosa", true);
	const open = addCase(clientId, "Caso comum");
	const hidden = await agree(fixed(900_000, "2026-03-01"), { caseId: sealed });
	await agree(fixed(2_000, "2026-03-02"), { caseId: open });
	await agree(fixed(123_456, "2026-03-20"));
	await pay(hidden.installments[0].id, 100_000);
	await call("POST", "/expenses", {
		idempotencyKey: randomUUID(),
		description: "Perícia sigilosa",
		amountCents: 7_000,
		spentOn: "2026-03-01",
		caseId: sealed,
	});
	const agent = asAgent(ctx);

	const listed = await tool("list_receivables").run(agent, {});
	expect(listed).toMatchObject({
		until: "2026-04-14",
		count: 2,
		totalRemaining: "R$ 1.254,56",
		truncated: false,
		items: [
			{
				client: "Cliente de teste",
				case: "Caso comum",
				dueOn: "2026-03-02",
				overdue: true,
				remaining: "R$ 20,00",
			},
			{ case: null, overdue: false, remaining: "R$ 1.234,56" },
		],
	});
	expect(
		await tool("list_receivables").run(agent, { overdueOnly: true }),
	).toMatchObject({ count: 1, totalRemaining: "R$ 20,00" });
	expect(await tool("get_finance_summary").run(agent, {})).toMatchObject({
		month: "2026-03",
		received: "R$ 0,00",
		expected: "R$ 1.254,56",
		overdue: "R$ 20,00",
		expenses: "R$ 0,00",
	});
	expect(
		await service.installments.api.listReceivables(agent, {
			until: "2026-12-31",
		}),
	).toHaveLength(2);
	// A pessoa vê tudo.
	expect((await summary("2026-03")).receivedCents).toBe(100_000);
});

test("se clientes e casos caírem, a pessoa vê os valores; o agente não vê nada", async () => {
	await agree(fixed(1_000), { caseId: addCase(clientId, "Caso") });
	othersDown = true;
	const { status, body } = await call("GET", "/installments");
	expect(status).toBe(200);
	expect(body.items).toMatchObject([
		{ amountCents: 1_000, clientName: null, caseTitle: null },
	]);
	await expect(
		tool("get_finance_summary").run(asAgent(ctx), {}),
	).rejects.toThrow("cases fora do ar");
});

test("o módulo monta com contrato, rotas, rotina diária e ferramentas", async () => {
	const instance = financeModule.create({
		db: database.forModule("finance"),
		env: {},
		logger: silentLogger,
		jobs: recordingJobQueue(),
		deps: { clients, cases },
	});
	await instance.jobs[0]?.run(systemContext(ctx.tenantId, "rotina"));
	expect(instance.jobs.map(({ name, cron }) => [name, cron])).toEqual([
		["extend-monthly-agreements", "20 3 * * *"],
	]);
	expect(
		await instance.api.listReceivables(ctx, { until: "2099-01-01" }),
	).toEqual([]);
});

test("reenviar o mesmo pagamento devolve o original e não recebe duas vezes", async () => {
	const { installments } = await agree(fixed(10_000));
	const target = installments[0].id;
	const key = randomUUID();
	const results = await Promise.all(
		[1, 2, 3, 4].map(() => pay(target, 10_000, "2026-03-15", key)),
	);
	// Vale mesmo com a parcela já quitada pelo primeiro envio.
	expect(results.map(({ status }) => status)).toEqual([201, 201, 201, 201]);
	const ids = [...new Set(results.map(({ body }) => body.payment.id))];
	expect(ids).toHaveLength(1);
	expect((await call("GET", "/payments")).body.total).toBe(1);
	const registered = (await database.pendingEvents("finance")).filter(
		(event) =>
			event.tenantId === ctx.tenantId &&
			(event.payload as { action?: string }).action === "payment.registered",
	);
	expect(registered).toHaveLength(1);

	await call("POST", `/payments/${ids[0]}/reverse`, { reason: "engano" });
	const afterReversal = await pay(target, 10_000, "2026-03-15", key);
	expect(afterReversal.body).toMatchObject({
		payment: { id: ids[0], reversalReason: "engano" },
		installment: { paidCents: 0 },
	});
});

test("a mesma chave com outro valor ou outra parcela é recusada, e vale por escritório", async () => {
	const { installments } = await agree({
		kind: "installments",
		amountCents: 20_000,
		count: 2,
		firstDueOn: "2026-03-20",
	});
	const key = randomUUID();
	const raced = await Promise.all(
		installments.map(({ id }: { id: string }) =>
			pay(id, 1_000, "2026-03-15", key),
		),
	);
	expect(raced.map(({ status }) => status).sort()).toEqual([201, 409]);
	expect((await pay(installments[0].id, 2_000, "2026-03-15", key)).status).toBe(
		409,
	);
	expect((await summary("2026-03")).receivedCents).toBe(1_000);

	ctx = testContext();
	const other = await agree(fixed(1_000));
	const target = other.installments[0].id;
	expect((await pay(target, 1_000, "2026-03-15", key)).status).toBe(201);
	const withoutKey = await call("POST", `/installments/${target}/payments`, {
		amountCents: 1,
		receivedOn: "2026-03-15",
		method: "pix",
	});
	expect(withoutKey.status).toBe(400);
});

test("só dono e administrador usam o financeiro, na tela e pelo agente", async () => {
	const { id } = await agree(fixed(1_000));
	const reason = { reason: "motivo" };
	const payloads: Record<string, Record<string, unknown> | undefined> = {
		"GET /summary": undefined,
		"GET /agreements": undefined,
		"POST /agreements": {
			idempotencyKey: randomUUID(),
			clientId,
			description: "Contrato",
			terms: fixed(100),
		},
		"GET /agreements/:id": undefined,
		"PATCH /agreements/:id": { description: "Outro" },
		"POST /agreements/:id/success-fee": {
			idempotencyKey: randomUUID(),
			baseCents: 100,
			dueOn: "2026-03-20",
		},
		"GET /agreements/:id/closing-preview?endsOn=2026-03-20": undefined,
		"POST /agreements/:id/close": { endsOn: "2026-03-20" },
		"GET /installments": undefined,
		"POST /installments/:id/due-date": { dueOn: "2026-03-21" },
		"POST /installments/:id/cancel": reason,
		"POST /installments/:id/payments": {
			idempotencyKey: randomUUID(),
			amountCents: 1,
			receivedOn: "2026-03-15",
			method: "pix",
		},
		"GET /payments": undefined,
		"POST /payments/:id/reverse": reason,
		"GET /expenses": undefined,
		"POST /expenses": {
			idempotencyKey: randomUUID(),
			description: "Custas",
			amountCents: 1,
			spentOn: "2026-03-01",
		},
		"POST /expenses/:id/cancel": reason,
	};
	// Rota nova precisa entrar nesta lista.
	expect(
		Object.keys(payloads)
			.map((route) => route.split("?")[0])
			.sort(),
	).toEqual([...routes].sort());
	const { tenantId } = ctx;
	const as = (role: "admin" | "member") =>
		testContext({
			tenantId,
			actor: { kind: "user", userId: randomUUID(), role },
		});
	ctx = as("member");
	for (const [route, payload] of Object.entries(payloads)) {
		const [method, url = ""] = route.split(" ");
		const response = await call(
			method as "GET" | "POST" | "PATCH",
			url.replace(":id", id),
			payload,
		);
		expect(response, route).toMatchObject({
			status: 403,
			body: { code: "forbidden" },
		});
	}
	ctx = as("admin");
	expect((await call("GET", "/summary")).status).toBe(200);
	expect((await call("GET", `/agreements/${id}`)).status).toBe(200);

	// O agente herda o papel da pessoa que o autorizou.
	const agentOf = (role: "admin" | "member"): RequestContext => ({
		...ctx,
		actor: { kind: "agent", userId: randomUUID(), role, clientId: "c" },
	});
	for (const { name } of financeTools(service)) {
		await expect(tool(name).run(agentOf("member"), {})).rejects.toMatchObject({
			code: "forbidden",
		});
		await tool(name).run(agentOf("admin"), {});
	}
	await expect(
		service.installments.api.listReceivables(as("member"), {
			until: "2026-12-31",
		}),
	).rejects.toMatchObject({ code: "forbidden" });
});

test("agente vê o que falta receber e nunca o CPF digitado na descrição", async () => {
	clientId = addClient("Fulana 529.982.247-25");
	const { installments } = await agree(fixed(50_000), {
		description: "Honorários CPF 52998224725",
	});
	await pay(installments[0].id, 12_345);
	const agent = asAgent(ctx);
	expect(await tool("list_receivables").run(agent, {})).toMatchObject({
		totalRemaining: "R$ 376,55",
		items: [
			{
				client: "Fulana [CPF/CNPJ oculto]",
				description: "Honorários CPF [CPF/CNPJ oculto]",
				amount: "R$ 500,00",
				alreadyPaid: "R$ 123,45",
				remaining: "R$ 376,55",
			},
		],
	});
	const describedTo = async (reader: RequestContext) =>
		(
			await service.installments.api.listReceivables(reader, {
				until: "2026-12-31",
			})
		).map(({ description }) => description);
	expect(await describedTo(agent)).toEqual([
		"Honorários CPF [CPF/CNPJ oculto]",
	]);
	expect(await describedTo(ctx)).toEqual(["Honorários CPF 52998224725"]);
});

const statuses = (parts: { status: string }[]) =>
	parts.map(({ status }) => status);
const closingPreview = (id: string, endsOn: string) =>
	call("GET", `/agreements/${id}/closing-preview?endsOn=${endsOn}`);

test("encerrar contrato mensal que já terminou não cria dívida nem muda o fim", async () => {
	now = new Date("2026-11-20T15:00:00Z");
	const { id, installments } = await agree({
		kind: "monthly",
		amountCents: 50_000,
		firstDueOn: "2026-01-10",
		endsOn: "2026-06-10",
	});
	expect(installments).toHaveLength(6);
	const before = (await summary("2026-11")).overdueCents;
	expect(before).toBe(300_000);

	expect((await closingPreview(id, "2026-11-20")).body).toEqual({
		endsOn: "2026-06-10",
		cancelledCents: 0,
		installments: [],
	});
	const { body } = await call("POST", `/agreements/${id}/close`, {
		endsOn: "2026-11-20",
	});
	expect(body).toMatchObject({ status: "closed", endsOn: "2026-06-10" });
	expect(body.installments).toHaveLength(6);
	expect((await summary("2026-11")).overdueCents).toBe(before);
});

test("encerrar mensal cancela pelo mês do contrato, não pelo vencimento renegociado", async () => {
	now = new Date("2026-11-20T15:00:00Z");
	const { id, installments } = await agree({
		kind: "monthly",
		amountCents: 50_000,
		firstDueOn: "2026-10-10",
	});
	const move = (index: number, dueOn: string) =>
		call("POST", `/installments/${installments[index].id}/due-date`, { dueOn });
	// Novembro foi trabalhado e só o pagamento ficou para janeiro; dezembro não chega a existir.
	await move(1, "2027-01-15");
	await move(2, "2026-11-25");
	await pay(installments[2].id, 10_000, "2026-11-20");

	const preview = (await closingPreview(id, "2026-11-30")).body;
	expect(preview.endsOn).toBe("2026-11-30");
	expect(preview.installments).toHaveLength(12);
	expect(preview.installments[0]).toEqual({
		id: installments[2].id,
		description: "Ação de cobrança (12/2026)",
		dueOn: "2026-11-25",
		openCents: 40_000,
	});
	expect(preview.cancelledCents).toBe(40_000 + 11 * 50_000);
	// Ver a prévia não muda nada.
	expect((await call("GET", `/agreements/${id}`)).body.status).toBe("active");

	const { body } = await call("POST", `/agreements/${id}/close`, {
		endsOn: "2026-11-30",
	});
	const cancelled = body.installments.filter(
		(part: { status: string }) => part.status === "cancelled",
	);
	const idsOf = (parts: { id: string }[]) =>
		parts.map((part) => part.id).sort();
	expect(idsOf(cancelled)).toEqual(idsOf(preview.installments));
	expect(
		body.installments.find(
			(part: { id: string }) => part.id === installments[1].id,
		),
	).toMatchObject({ status: "open", openCents: 50_000 });
});

test("encerrar nunca cancela honorários de êxito já lançados", async () => {
	const { id } = await agree({ kind: "success_fee", successFeeBps: 3_000 });
	await call("POST", `/agreements/${id}/success-fee`, {
		idempotencyKey: randomUUID(),
		baseCents: 100_000,
		dueOn: "2026-04-14",
	});
	expect((await closingPreview(id, "2026-03-15")).body.installments).toEqual(
		[],
	);
	const { body } = await call("POST", `/agreements/${id}/close`, {
		endsOn: "2026-03-15",
	});
	expect(body.installments).toMatchObject([
		{ status: "open", openCents: 30_000 },
	]);
});

test("encerrar parcelado mantém a parcela adiada que já tinha vencido", async () => {
	const { id, installments } = await agree({
		kind: "installments",
		amountCents: 40_000,
		count: 4,
		firstDueOn: "2026-02-10",
	});
	const move = (index: number, dueOn: string) =>
		call("POST", `/installments/${installments[index].id}/due-date`, { dueOn });
	await move(1, "2026-08-01");
	await move(3, "2026-03-14");
	const preview = await closingPreview(id, "2026-03-15");
	expect(
		preview.body.installments.map((part: { id: string }) => part.id),
	).toEqual([installments[2].id]);
	const { body } = await call("POST", `/agreements/${id}/close`, {
		endsOn: "2026-03-15",
	});
	expect(statuses(body.installments).sort()).toEqual([
		"cancelled",
		"open",
		"overdue",
		"overdue",
	]);
	expect((await closingPreview(id, "2026-03-15")).status).toBe(409);
});

test("contrato, êxito e despesa enviados em dobro são gravados uma vez só", async () => {
	const twice = (url: string, payload: Record<string, unknown>) =>
		Promise.all([1, 2, 3].map(() => call("POST", url, payload)));
	const agreementRequest = {
		idempotencyKey: randomUUID(),
		clientId,
		description: "Êxito",
		terms: { kind: "success_fee", successFeeBps: 1_000 },
	};
	const created = await twice("/agreements", agreementRequest);
	expect(created.map(({ status }) => status)).toEqual([201, 201, 201]);
	const { id } = created[0]?.body ?? {};
	expect(new Set(created.map(({ body }) => body.id))).toEqual(new Set([id]));
	expect((await call("GET", "/agreements")).body.total).toBe(1);

	const charge = {
		idempotencyKey: randomUUID(),
		baseCents: 100_000,
		dueOn: "2026-04-10",
	};
	const url = `/agreements/${id}/success-fee`;
	expect(
		(await twice(url, charge)).map(({ body }) => body.installments.length),
	).toEqual([1, 1, 1]);
	// Cobrança nova, com chave nova, continua valendo.
	const second = { ...charge, idempotencyKey: randomUUID() };
	expect((await call("POST", url, second)).body.installments).toHaveLength(2);

	const expense = {
		idempotencyKey: randomUUID(),
		description: "Custas",
		amountCents: 500,
		spentOn: "2026-03-01",
	};
	const spent = await twice("/expenses", expense);
	expect(new Set(spent.map(({ body }) => body.id)).size).toBe(1);
	expect((await call("GET", "/expenses")).body.total).toBe(1);

	const audited = (await database.pendingEvents("finance"))
		.filter((event) => event.tenantId === ctx.tenantId)
		.map((event) => (event.payload as { action: string }).action);
	expect(audited).toEqual([
		"agreement.created",
		"agreement.success_fee_charged",
		"agreement.success_fee_charged",
		"expense.registered",
	]);

	// Dados diferentes, ou outra operação, com chave já usada: recusado.
	for (const [target, payload] of [
		["/agreements", { ...agreementRequest, description: "Outro" }],
		[url, { ...charge, baseCents: 200_000 }],
		["/expenses", { ...expense, amountCents: 501 }],
		["/expenses", { ...expense, idempotencyKey: charge.idempotencyKey }],
	] as const) {
		expect((await call("POST", target, payload)).status, target).toBe(409);
	}
	for (const [target, payload] of [
		["/agreements", agreementRequest],
		[url, charge],
		["/expenses", expense],
	] as const) {
		const { idempotencyKey: _, ...withoutKey } = payload;
		expect((await call("POST", target, withoutKey)).status, target).toBe(400);
	}
});

test("envio que falhou libera a chave para tentar de novo", async () => {
	const { id } = await agree({ kind: "success_fee", successFeeBps: 1 });
	const idempotencyKey = randomUUID();
	const charge = (baseCents: number) =>
		call("POST", `/agreements/${id}/success-fee`, {
			idempotencyKey,
			baseCents,
			dueOn: "2026-04-10",
		});
	expect((await charge(1)).status).toBe(422);
	expect((await charge(100_000)).status).toBe(200);
});
