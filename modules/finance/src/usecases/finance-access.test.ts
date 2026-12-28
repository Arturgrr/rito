import { randomUUID } from "node:crypto";
import { type RequestContext, systemContext } from "@rito/module-kit";
import { asAgent, testContext } from "@rito/module-kit/testing";
import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { fixed, setupFinance } from "../testing/finance-office.ts";

const office = setupFinance();
const { call, agree, pay, summary, tool } = office;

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
	office.ctx = testContext();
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
			office.useCases.createFeeAgreement.execute(actor, {
				idempotencyKey: randomUUID(),
				clientId: office.clientId,
				caseId: null,
				description: "x",
				notes: null,
				terms: { kind: "fixed", amountCents: 1, dueOn: "2026-03-20" },
			}),
		(actor) =>
			office.useCases.updateFeeAgreement.execute(actor, id, {
				description: "x",
			}),
		(actor) =>
			office.useCases.chargeSuccessFee.execute(actor, id, {
				idempotencyKey: randomUUID(),
				baseCents: 1,
				dueOn: "2026-03-20",
			}),
		(actor) =>
			office.useCases.closeFeeAgreement.execute(actor, id, {
				endsOn: "2026-03-20",
				reason: null,
			}),
		(actor) =>
			office.useCases.changeInstallmentDueDate.execute(
				actor,
				target,
				"2026-04-01",
			),
		(actor) => office.useCases.cancelInstallment.execute(actor, target, "x"),
		(actor) =>
			office.useCases.registerPayment.execute(actor, target, {
				idempotencyKey: randomUUID(),
				amountCents: 1,
				receivedOn: "2026-03-15",
				method: "pix",
				notes: null,
			}),
		(actor) => office.useCases.reversePayment.execute(actor, paymentId, "x"),
		(actor) =>
			office.useCases.registerExpense.execute(actor, {
				idempotencyKey: randomUUID(),
				description: "x",
				amountCents: 1,
				spentOn: "2026-03-01",
				clientId: null,
				caseId: null,
				reimbursable: false,
			}),
		(actor) =>
			office.useCases.cancelExpense.execute(actor, expense.body.id, "x"),
	];
	const agent = asAgent(office.ctx);
	for (const actor of [agent, systemContext(office.ctx.tenantId, "rotina")]) {
		for (const attempt of attempts) {
			await expect(attempt(actor)).rejects.toMatchObject({
				code: "human_required",
			});
		}
	}
	const page = { page: 1, pageSize: 10 };
	for (const read of [
		office.useCases.extendMonthlyAgreements.execute(agent),
		office.useCases.getFeeAgreement.execute(agent, id),
		office.useCases.listFeeAgreements.execute(agent, page),
		office.useCases.listInstallments.execute(agent, page),
		office.useCases.listPayments.execute(agent, page),
		office.useCases.listExpenses.execute(agent, page),
	]) {
		await expect(read).rejects.toMatchObject({ code: "human_required" });
	}
	expect(office.agentTools.map(({ name, effect }) => [name, effect])).toEqual([
		["get_finance_summary", "read"],
		["list_receivables", "read"],
	]);
});

test("o próprio banco recusa inserção de agente em qualquer tabela do financeiro", async () => {
	const { installments } = await agree(fixed(1_000));
	const agent = asAgent(office.ctx);
	const db = office.database.forModule("finance");
	const t = office.ctx.tenantId;
	for (const statement of [
		sql`insert into finance.agreements (tenant_id, client_id, kind, description, amount_cents, first_due_on) values (${t}, ${office.clientId}, 'fixed', 'x', 1, '2026-01-01')`,
		sql`insert into finance.payments (tenant_id, installment_id, amount_cents, received_on, method, created_by_user_id) values (${t}, ${installments[0].id}, 1, '2026-01-01', 'pix', ${office.clientId})`,
		sql`insert into finance.expenses (tenant_id, description, amount_cents, spent_on, reimbursable) values (${t}, 'x', 1, '2026-01-01', false)`,
		sql`update finance.installments set due_on = '2030-01-01'`,
	]) {
		await expect(
			db.run(agent, ({ tx }) => tx.execute(statement)),
		).rejects.toMatchObject({ code: "25006" });
	}
});

test("só dono e administrador usam o financeiro, na tela e pelo agente", async () => {
	const { id } = await agree(fixed(1_000));
	const reason = { reason: "motivo" };
	const payloads: Record<string, Record<string, unknown> | undefined> = {
		"GET /summary": undefined,
		"GET /agreements": undefined,
		"POST /agreements": {
			idempotencyKey: randomUUID(),
			clientId: office.clientId,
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
	).toEqual([...office.routes].sort());
	const { tenantId } = office.ctx;
	const as = (role: "admin" | "member") =>
		testContext({
			tenantId,
			actor: { kind: "user", userId: randomUUID(), role },
		});
	office.ctx = as("member");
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
	office.ctx = as("admin");
	expect((await call("GET", "/summary")).status).toBe(200);
	expect((await call("GET", `/agreements/${id}`)).status).toBe(200);

	// O agente herda o papel da pessoa que o autorizou.
	const agentOf = (role: "admin" | "member"): RequestContext => ({
		...office.ctx,
		actor: { kind: "agent", userId: randomUUID(), role, clientId: "c" },
	});
	for (const { name } of office.agentTools) {
		await expect(tool(name).run(agentOf("member"), {})).rejects.toMatchObject({
			code: "forbidden",
		});
		await tool(name).run(agentOf("admin"), {});
	}
	await expect(
		office.useCases.listReceivables.execute(as("member"), {
			until: "2026-12-31",
		}),
	).rejects.toMatchObject({ code: "forbidden" });
});
