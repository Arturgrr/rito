import { randomUUID } from "node:crypto";
import type { RequestContext } from "@rito/module-kit";
import { asAgent } from "@rito/module-kit/testing";
import { expect, test } from "vitest";
import { fixed, setupFinance } from "../../testing/finance-office.ts";

const office = setupFinance();
const { call, agree, pay, summary, tool, addClient, addCase } = office;

test("caso sigiloso não liberado some da lista e dos totais do agente", async () => {
	const sealed = addCase(office.clientId, "Guarda sigilosa", true);
	const open = addCase(office.clientId, "Caso comum");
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
	const agent = asAgent(office.ctx);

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
		await office.useCases.listReceivables.execute(agent, {
			until: "2026-12-31",
		}),
	).toHaveLength(2);
	// A pessoa vê tudo.
	expect((await summary("2026-03")).receivedCents).toBe(100_000);
});

test("se clientes e casos caírem, a pessoa vê os valores; o agente não vê nada", async () => {
	await agree(fixed(1_000), { caseId: addCase(office.clientId, "Caso") });
	office.othersDown = true;
	const { status, body } = await call("GET", "/installments");
	expect(status).toBe(200);
	expect(body.items).toMatchObject([
		{ amountCents: 1_000, clientName: null, caseTitle: null },
	]);
	await expect(
		tool("get_finance_summary").run(asAgent(office.ctx), {}),
	).rejects.toThrow("cases fora do ar");
});

test("agente vê o que falta receber e nunca o CPF digitado na descrição", async () => {
	office.clientId = addClient("Fulana 529.982.247-25");
	const { installments } = await agree(fixed(50_000), {
		description: "Honorários CPF 52998224725",
	});
	await pay(installments[0].id, 12_345);
	const agent = asAgent(office.ctx);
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
			await office.useCases.listReceivables.execute(reader, {
				until: "2026-12-31",
			})
		).map(({ description }) => description);
	expect(await describedTo(agent)).toEqual([
		"Honorários CPF [CPF/CNPJ oculto]",
	]);
	expect(await describedTo(office.ctx)).toEqual(["Honorários CPF 52998224725"]);
});
