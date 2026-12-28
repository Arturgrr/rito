import { randomUUID } from "node:crypto";
import { testContext } from "@rito/module-kit/testing";
import { expect, test } from "vitest";
import { fixed, setupFinance } from "../testing/finance-office.ts";

const office = setupFinance();
const { call, agree, pay, summary } = office;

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
	const registered = (await office.database.pendingEvents("finance")).filter(
		(event) =>
			event.tenantId === office.ctx.tenantId &&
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

	office.ctx = testContext();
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

test("contrato, êxito e despesa enviados em dobro são gravados uma vez só", async () => {
	const twice = (url: string, payload: Record<string, unknown>) =>
		Promise.all([1, 2, 3].map(() => call("POST", url, payload)));
	const agreementRequest = {
		idempotencyKey: randomUUID(),
		clientId: office.clientId,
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

	const audited = (await office.database.pendingEvents("finance"))
		.filter((event) => event.tenantId === office.ctx.tenantId)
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
