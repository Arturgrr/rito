import { randomUUID } from "node:crypto";
import { systemContext } from "@rito/module-kit";
import { expect, test } from "vitest";
import { setupFinance } from "../../testing/finance-office.ts";

const office = setupFinance();
const { call, agree, pay, summary } = office;

const statuses = (parts: { status: string }[]) =>
	parts.map(({ status }) => status);
const closingPreview = (id: string, endsOn: string) =>
	call("GET", `/agreements/${id}/closing-preview?endsOn=${endsOn}`);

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
	office.now = new Date("2026-08-01T12:00:00Z");
	await office.useCases.extendMonthlyAgreements.execute(
		systemContext(office.ctx.tenantId, "rotina"),
	);
	expect(
		(await call("GET", `/agreements/${id}`)).body.installments,
	).toHaveLength(body.installments.length);
});

test("encerrar contrato mensal que já terminou não cria dívida nem muda o fim", async () => {
	office.now = new Date("2026-11-20T15:00:00Z");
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
	office.now = new Date("2026-11-20T15:00:00Z");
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
