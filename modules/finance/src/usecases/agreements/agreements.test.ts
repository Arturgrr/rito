import { randomUUID } from "node:crypto";
import { systemContext } from "@rito/module-kit";
import { expect, test } from "vitest";
import { fixed, setupFinance } from "../../testing/finance-office.ts";

const office = setupFinance();
const { call, agree, pay, addClient, addCase } = office;

test("contrato parcelado soma exatamente o total e vence todo mês", async () => {
	const caseId = addCase(office.clientId, "Cobrança");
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
	const events = (await office.database.pendingEvents("finance")).filter(
		(event) => event.tenantId === office.ctx.tenantId,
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
				clientId: office.clientId,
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
	office.now = new Date("2026-05-01T12:00:00Z");
	const system = systemContext(
		office.ctx.tenantId,
		"extend-monthly-agreements",
	);
	await Promise.all([
		office.useCases.extendMonthlyAgreements.execute(system),
		office.useCases.extendMonthlyAgreements.execute(system),
	]);
	const after = (await call("GET", `/agreements/${id}`)).body.installments;
	expect(after).toHaveLength(16);
	expect(after[5].status).toBe("cancelled");
	expect(new Set(after.map((item: { dueOn: string }) => item.dueOn)).size).toBe(
		16,
	);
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
