// @vitest-environment jsdom

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { closeScreen } from "../-test-browser.ts";
import { emptyPage, openScreen } from "../-test-screen.tsx";
import { installmentStatus } from "./-labels.ts";
import type { Agreement } from "./-queries.ts";

afterEach(closeScreen);

const id = "01a2ba14-990b-79d3-9333-b6861c1ecf30";
const caseId = "01a2ba14-990b-79d3-9333-b6861c1ecf31";
const clientId = "01a2ba14-990b-79d3-9333-b6861c1ecf32";
const otherId = "01a2ba14-990b-79d3-9333-b6861c1ecf33";
const paymentId = "01a2ba14-990b-79d3-9333-b6861c1ecf34";

const agreement: Agreement = {
	id,
	clientId,
	clientName: "Maria Exemplo",
	caseId,
	caseTitle: "Caso de exemplo",
	description: "Ação de exemplo",
	notes: null,
	kind: "monthly",
	status: "active",
	amountCents: 10_000,
	successFeeBps: null,
	firstDueOn: "2026-01-10",
	endsOn: "2026-02-28",
	installments: [],
};
const answers = {
	"GET /notifications/unread-count": { unread: 0 },
	"GET /finance/expenses": emptyPage,
	"GET /finance/agreements": emptyPage,
	"GET /finance/summary": {
		month: "2026-01",
		receivedCents: 0,
		expectedCents: 0,
		overdueCents: 0,
		expensesCents: 0,
		reimbursableExpensesCents: 0,
	},
	"GET /clients/": emptyPage,
	"GET /cases/": emptyPage,
	[`GET /finance/agreements/${id}`]: agreement,
};
const fill = (label: string | RegExp, value: string) =>
	fireEvent.change(screen.getByLabelText(label), { target: { value } });

test("reenviar a despesa repete a chave; uma despesa nova tem outra", async () => {
	const keys: string[] = [];
	let online = false;
	await openScreen("/financeiro/despesas", {
		...answers,
		"POST /finance/expenses": async (request: Request) => {
			keys.push((await request.json()).idempotencyKey);
			return online
				? Response.json({ id }, { status: 201 })
				: Response.json(
						{ code: "internal", message: "O servidor não respondeu." },
						{ status: 500 },
					);
		},
	});
	const register = async () => {
		fireEvent.click(
			await screen.findByRole("button", { name: "Nova despesa" }),
		);
		await screen.findByRole("dialog");
		fill("Despesa", "Custas");
		fill("Valor (R$)", "10,00");
		fireEvent.click(screen.getByRole("button", { name: "Registrar despesa" }));
	};
	await register();
	await waitFor(() =>
		expect(screen.getAllByText("O servidor não respondeu.")).toHaveLength(1),
	);
	expect(screen.getByLabelText<HTMLInputElement>("Despesa").value).toBe(
		"Custas",
	);
	online = true;
	fireEvent.click(screen.getByRole("button", { name: "Registrar despesa" }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	await register();
	await waitFor(() => expect(keys).toHaveLength(3));
	expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
	expect(keys[1]).toBe(keys[0]);
	expect(keys[2]).not.toBe(keys[0]);
});

test("encerrar mostra o que a API vai cancelar e só então deixa confirmar", async () => {
	let release = () => {};
	const waiting = new Promise<void>((resolve) => {
		release = resolve;
	});
	await openScreen(`/financeiro/contratos/${id}`, {
		...answers,
		[`GET /finance/agreements/${id}/closing-preview`]: async () => {
			await waiting;
			return {
				endsOn: "2026-02-28",
				cancelledCents: 12_345,
				installments: [
					{
						id: otherId,
						description: "Mensalidade adiada",
						dueOn: "2027-03-10",
						openCents: 12_345,
					},
				],
			};
		},
	});
	fireEvent.click(
		await screen.findByRole("button", { name: "Encerrar contrato" }),
	);
	const dialog = within(await screen.findByRole("dialog"));
	const confirm = dialog.getByRole<HTMLButtonElement>("button", {
		name: "Encerrar contrato",
	});
	expect(confirm.disabled).toBe(true);
	release();
	await dialog.findByText(/1 parcela será cancelada, no total de R\$\s123,45/);
	dialog.getByText(/Mensalidade adiada, vence em 10\/03\/2027/);
	dialog.getByText("Este contrato já termina em 28/02/2026");
	expect(confirm.disabled).toBe(false);
});

const legalCase = (clients: { id: string; name: string }[]) => ({
	id: caseId,
	title: "Caso de exemplo",
	clients,
});

test("novo contrato pedido no caso já vem com o cliente e o caso", async () => {
	const path = `/financeiro/contratos/novo?caso=${caseId}`;
	const maria = { id: clientId, name: "Maria Exemplo" };
	await openScreen(path, {
		...answers,
		[`GET /cases/${caseId}`]: legalCase([maria]),
	});
	expect(
		(await screen.findByLabelText<HTMLInputElement>("Cliente")).value,
	).toBe("Maria Exemplo");
	expect(screen.getByLabelText<HTMLInputElement>(/^Caso/).value).toBe(
		"Caso de exemplo",
	);
	await closeScreen();

	await openScreen(path, {
		...answers,
		[`GET /cases/${caseId}`]: legalCase([
			maria,
			{ id: otherId, name: "João Exemplo" },
		]),
	});
	expect(
		(await screen.findByLabelText<HTMLInputElement>("Cliente")).value,
	).toBe("");
	screen.getByText(/tem mais de um cliente/);
});

test("motivo do estorno respeita o limite da API", async () => {
	const reverse = vi.fn();
	await openScreen(`/financeiro/contratos/${id}`, {
		...answers,
		[`GET /finance/agreements/${id}`]: {
			...agreement,
			installments: [
				{
					id: otherId,
					agreementId: id,
					number: 1,
					description: "Mensalidade",
					amountCents: 10_000,
					dueOn: "2026-01-10",
					status: "paid",
					paidCents: 10_000,
					openCents: 0,
					cancelledAt: null,
					cancelReason: null,
					payments: [
						{
							id: paymentId,
							amountCents: 10_000,
							receivedOn: "2026-01-10",
							method: "pix",
							notes: null,
							reversedAt: null,
							reversalReason: null,
						},
					],
				},
			],
		},
		[`POST /finance/payments/${paymentId}/reverse`]: reverse,
	});
	fireEvent.click(await screen.findByRole("button", { name: /^Estornar/ }));
	await screen.findByRole("dialog");
	fill("Motivo", "a".repeat(501));
	fireEvent.click(screen.getByRole("button", { name: "Estornar pagamento" }));
	await screen.findByText("Escreva no máximo 500 letras.");
	expect(reverse).not.toHaveBeenCalled();
});

test("depois de uma ação, o sino confere de novo quantos avisos restam", async () => {
	let unread = 3;
	await openScreen("/financeiro/despesas", {
		...answers,
		"GET /notifications/unread-count": () => ({ unread }),
		"POST /finance/expenses": () => {
			unread = 1;
			return Response.json({ id }, { status: 201 });
		},
	});
	await screen.findAllByRole("button", { name: "3 avisos" });
	fireEvent.click(screen.getByRole("button", { name: "Nova despesa" }));
	await screen.findByRole("dialog");
	fill("Despesa", "Custas");
	fill("Valor (R$)", "10,00");
	fireEvent.click(screen.getByRole("button", { name: "Registrar despesa" }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	await screen.findAllByRole("button", { name: "1 aviso" }, { timeout: 6_000 });
}, 10_000);

test("parcela que vence hoje não aparece como a vencer", () => {
	const today = "2026-01-10";
	const label = (dueOn: string, status: "open" | "overdue" | "paid" = "open") =>
		installmentStatus({ status, dueOn }, today).label;
	expect(label(today)).toBe("Vence hoje");
	expect(label("2026-01-11")).toBe("A vencer");
	expect(label("2026-01-09", "overdue")).toBe("Atrasada");
	expect(label(today, "paid")).toBe("Paga");
});
