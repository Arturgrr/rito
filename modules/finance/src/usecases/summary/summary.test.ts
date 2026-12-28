import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { fixed, setupFinance } from "../../testing/finance-office.ts";

const office = setupFinance();
const { call, agree, pay, summary } = office;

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
	await spend(5_000, { clientId: office.clientId, reimbursable: true });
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
