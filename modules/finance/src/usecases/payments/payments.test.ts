import { expect, test } from "vitest";
import { fixed, setupFinance } from "../../testing/finance-office.ts";

const office = setupFinance();
const { call, agree, pay, summary } = office;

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
	const [row] = await office.database.asOwner<{ paid: string; sum: string }>(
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
		office.database.asOwner(
			"update finance.installments set paid_cents = 101 where id = $1",
			[installments[0].id],
		),
	).rejects.toThrow(/installments_paid/);
	await expect(
		office.database.asOwner(
			`insert into finance.agreements (tenant_id, client_id, kind, description)
			 values ($1, $2, 'success_fee', 'sem percentual')`,
			[office.ctx.tenantId, office.clientId],
		),
	).rejects.toThrow(/agreements_terms_ck/);
});

test("pagamento e despesa no futuro são recusados pelo dia de São Paulo", async () => {
	const { installments } = await agree(fixed(1_000));
	// 23:30 de 31 de março em São Paulo já é 1º de abril em UTC.
	office.now = new Date("2026-04-01T02:30:00Z");
	expect((await pay(installments[0].id, 100, "2026-04-01")).status).toBe(400);
	expect((await pay(installments[0].id, 100, "2026-03-31")).status).toBe(201);
	expect((await call("GET", "/summary")).body).toMatchObject({
		month: "2026-03",
		receivedCents: 100,
	});
	office.now = new Date("2026-04-01T03:00:00Z");
	expect((await pay(installments[0].id, 100, "2026-04-01")).status).toBe(201);
	expect((await call("GET", "/summary")).body).toMatchObject({
		month: "2026-04",
		receivedCents: 100,
	});
});
