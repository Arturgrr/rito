import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { setupFinance } from "../../testing/finance-office.ts";

const office = setupFinance();
const { call } = office;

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
		clientId: office.clientId,
		reimbursable: true,
	});
	expect((await call("GET", "/expenses?reimbursable=true")).body).toMatchObject(
		{ total: 1, items: [{ clientId: office.clientId, reimbursable: true }] },
	);
	expect((await call("GET", "/expenses?reimbursable=false")).body.total).toBe(
		1,
	);
});
