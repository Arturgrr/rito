import { systemContext } from "@rito/module-kit";
import { expect, test } from "vitest";
import { fixed, setupFinance } from "../../testing/finance-office.ts";

const office = setupFinance();
const { call, agree, pay, summary } = office;

test("parcela vence hoje e só atrasa depois da meia-noite de São Paulo", async () => {
	await agree(fixed(5_000, "2026-03-31"));
	const overdue = async () =>
		(await call("GET", "/installments?status=overdue")).body.total;
	office.now = new Date("2026-04-01T02:59:59Z");
	expect(await overdue()).toBe(0);
	expect((await summary("2026-03")).overdueCents).toBe(0);
	office.now = new Date("2026-04-01T03:00:00Z");
	expect(await overdue()).toBe(1);
	expect((await summary("2026-03")).overdueCents).toBe(5_000);
	// O atraso de março segue aparecendo no resumo de abril.
	expect(await summary("2026-04")).toMatchObject({
		expectedCents: 0,
		overdueCents: 5_000,
	});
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
		await office.useCases.listReceivables.execute(
			systemContext(office.ctx.tenantId, "avisos"),
			{ until: "2026-04-19" },
		),
	).toEqual([
		{
			id: installments[0].id,
			clientId: office.clientId,
			caseId: null,
			description: "Ação de cobrança (1/3)",
			amountCents: 30_000,
			paidCents: 10_000,
			dueOn: "2026-02-20",
			paidOn: null,
		},
	]);
});
