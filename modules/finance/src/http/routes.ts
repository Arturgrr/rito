import {
	civilDate,
	ctxOf,
	errorResponses,
	idParams,
	pageOf,
	pageQuery,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { FinanceService } from "../core/finance-service.ts";
import { MAX_CENTS } from "../core/money.ts";
import { feeKinds, paymentMethods } from "../database/schema/index.ts";

const positiveCents = z
	.number()
	.int()
	.min(1)
	.max(MAX_CENTS)
	.describe("Valor inteiro em centavos: R$ 10,50 é 1050");
const cents = z.number().int().min(0);
const description = z.string().trim().min(2).max(200);
const notes = z.string().trim().min(1).max(2000).nullable();
const reason = z.string().trim().min(3).max(500);
const idempotencyKey = z
	.uuid()
	.describe(
		"Gere uma por formulário e mantenha ao reenviar: a repetição devolve o registro original. A mesma chave com dados diferentes é recusada",
	);
const reasonBody = z.object({ reason });

const terms = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("fixed"),
		amountCents: positiveCents,
		dueOn: civilDate,
	}),
	z.object({
		kind: z.literal("installments"),
		amountCents: positiveCents.describe(
			"Total do contrato em centavos. As sobras da divisão vão, um centavo por vez, para as primeiras parcelas",
		),
		count: z.number().int().min(2).max(120),
		firstDueOn: civilDate,
	}),
	z.object({
		kind: z.literal("success_fee"),
		successFeeBps: z
			.number()
			.int()
			.min(1)
			.max(10_000)
			.describe("Pontos-base: 30% é 3000"),
	}),
	z.object({
		kind: z.literal("monthly"),
		amountCents: positiveCents.describe("Valor de cada mês, em centavos"),
		firstDueOn: civilDate,
		endsOn: civilDate.nullable().default(null),
	}),
]);

const names = {
	clientName: z.string().nullable(),
	caseTitle: z.string().nullable(),
};

const agreement = z.object({
	id: z.uuid(),
	clientId: z.uuid(),
	caseId: z.uuid().nullable(),
	...names,
	kind: z.enum(feeKinds),
	status: z.enum(["active", "closed"]),
	description: z.string(),
	notes: z.string().nullable(),
	amountCents: cents.nullable(),
	successFeeBps: z.number().int().nullable(),
	firstDueOn: civilDate.nullable(),
	endsOn: civilDate.nullable(),
});

const installmentBase = z.object({
	id: z.uuid(),
	agreementId: z.uuid(),
	clientId: z.uuid(),
	caseId: z.uuid().nullable(),
	description: z.string(),
	number: z.number().int(),
	amountCents: cents,
	paidCents: cents,
	openCents: cents.describe("Quanto falta receber"),
	dueOn: civilDate,
	paidOn: civilDate.nullable(),
	status: z.enum(["open", "overdue", "paid", "cancelled"]),
	cancelReason: z.string().nullable(),
});
const installment = installmentBase.extend(names);

const paymentBase = z.object({
	id: z.uuid(),
	amountCents: cents,
	receivedOn: civilDate,
	method: z.enum(paymentMethods),
	notes: z.string().nullable(),
	reversedAt: z.iso.datetime().nullable(),
	reversalReason: z.string().nullable(),
});

const agreementDetail = agreement.extend({
	installments: z.array(
		installmentBase.extend({ payments: z.array(paymentBase) }),
	),
});

const expense = z.object({
	id: z.uuid(),
	description: z.string(),
	amountCents: cents,
	spentOn: civilDate,
	clientId: z.uuid().nullable(),
	caseId: z.uuid().nullable(),
	...names,
	reimbursable: z.boolean(),
	cancelledAt: z.iso.datetime().nullable(),
	cancelReason: z.string().nullable(),
});

const byClientAndCase = {
	clientId: z.uuid().optional(),
	caseId: z.uuid().optional(),
};
const byPeriod = { from: civilDate.optional(), to: civilDate.optional() };

const agreementResponse = { 200: agreementDetail, ...errorResponses };
const installmentResponse = { 200: installment, ...errorResponses };

export function financeRoutes(service: FinanceService): FastifyPluginAsyncZod {
	const { agreements, installments, expenses } = service;
	return async (app) => {
		app.get(
			"/summary",
			{
				schema: {
					operationId: "getFinanceSummary",
					summary: "Recebido, previsto, atrasado e despesas de um mês",
					description:
						"Previsto é o valor das parcelas que vencem no mês, pagas ou não. Atrasado soma o que venceu até o fim do mês, inclusive de meses anteriores, e segue em aberto hoje. Pagamento estornado não conta em mês nenhum.",
					querystring: z.object({
						month: z
							.string()
							.regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
							.optional()
							.describe("AAAA-MM. Padrão: mês atual"),
					}),
					response: {
						200: z.object({
							month: z.string(),
							receivedCents: cents,
							expectedCents: cents,
							overdueCents: cents,
							expensesCents: cents,
							reimbursableExpensesCents: cents.describe(
								"Parte das despesas que o cliente deve reembolsar",
							),
						}),
						...errorResponses,
					},
				},
			},
			(request) => service.monthlySummary(ctxOf(request), request.query.month),
		);

		app.get(
			"/agreements",
			{
				schema: {
					operationId: "listFeeAgreements",
					summary: "Contratos de honorários",
					querystring: pageQuery.extend({
						...byClientAndCase,
						status: z.enum(["active", "closed"]).optional(),
					}),
					response: {
						200: pageOf(
							agreement.extend({
								paidCents: cents,
								openCents: cents.describe(
									"Saldo das parcelas já criadas. No mensal, inclui os próximos 12 meses",
								),
								overdueCents: cents,
							}),
						),
						...errorResponses,
					},
				},
			},
			(request) => agreements.list(ctxOf(request), request.query),
		);

		app.post(
			"/agreements",
			{
				schema: {
					operationId: "createFeeAgreement",
					summary: "Cria um contrato de honorários e suas parcelas",
					body: z.object({
						idempotencyKey,
						clientId: z.uuid(),
						caseId: z.uuid().nullable().default(null),
						description,
						notes: notes.default(null),
						terms,
					}),
					response: { 201: agreementDetail, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await agreements.create(ctxOf(request), request.body)),
		);

		app.get(
			"/agreements/:id",
			{
				schema: {
					operationId: "getFeeAgreement",
					summary: "Contrato com parcelas e pagamentos",
					params: idParams,
					response: agreementResponse,
				},
			},
			(request) => agreements.get(ctxOf(request), request.params.id),
		);

		app.patch(
			"/agreements/:id",
			{
				schema: {
					operationId: "updateFeeAgreement",
					summary: "Altera a descrição ou a observação do contrato",
					params: idParams,
					body: z
						.object({ description, notes })
						.partial()
						.refine((data) => Object.keys(data).length > 0, {
							message: "Informe o que mudar.",
						}),
					response: agreementResponse,
				},
			},
			(request) =>
				agreements.edit(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/agreements/:id/success-fee",
			{
				schema: {
					operationId: "chargeSuccessFee",
					summary: "Lança a parcela de êxito sobre o valor obtido",
					description:
						"O percentual do contrato é aplicado à base; meio centavo arredonda para cima.",
					params: idParams,
					body: z.object({
						idempotencyKey,
						baseCents: positiveCents,
						dueOn: civilDate,
					}),
					response: agreementResponse,
				},
			},
			(request) =>
				agreements.chargeSuccessFee(
					ctxOf(request),
					request.params.id,
					request.body,
				),
		);

		app.get(
			"/agreements/:id/closing-preview",
			{
				schema: {
					operationId: "previewFeeAgreementClosing",
					summary: "Mostra o que seria cancelado ao encerrar o contrato",
					params: idParams,
					querystring: z.object({ endsOn: civilDate }),
					response: {
						200: z.object({
							endsOn: civilDate.describe(
								"Fim que vai valer: o do contrato, se for antes do pedido",
							),
							cancelledCents: cents,
							installments: z.array(
								installmentBase.pick({
									id: true,
									description: true,
									dueOn: true,
									openCents: true,
								}),
							),
						}),
						...errorResponses,
					},
				},
			},
			(request) =>
				agreements.previewClosing(
					ctxOf(request),
					request.params.id,
					request.query.endsOn,
				),
		);

		app.post(
			"/agreements/:id/close",
			{
				schema: {
					operationId: "closeFeeAgreement",
					summary: "Encerra o contrato",
					description:
						"Cancela as parcelas em aberto previstas para depois de `endsOn`, pelo vencimento original. As anteriores continuam devidas, mesmo adiadas, e êxito já lançado nunca é cancelado. Se o contrato já tinha um fim anterior, ele é mantido. Confira antes em `closing-preview`.",
					params: idParams,
					body: z.object({
						endsOn: civilDate,
						reason: reason.nullable().default(null),
					}),
					response: agreementResponse,
				},
			},
			(request) =>
				agreements.close(ctxOf(request), request.params.id, request.body),
		);

		app.get(
			"/installments",
			{
				schema: {
					operationId: "listInstallments",
					summary: "Parcelas de honorários",
					description:
						"`receivable` são todas as em aberto, inclusive vencidas. `from` e `to` filtram o vencimento.",
					querystring: pageQuery.extend({
						...byClientAndCase,
						...byPeriod,
						status: z
							.enum(["receivable", "overdue", "paid", "cancelled"])
							.optional(),
					}),
					response: { 200: pageOf(installment), ...errorResponses },
				},
			},
			(request) => installments.list(ctxOf(request), request.query),
		);

		app.post(
			"/installments/:id/due-date",
			{
				schema: {
					operationId: "changeInstallmentDueDate",
					summary: "Muda o vencimento de uma parcela em aberto",
					params: idParams,
					body: z.object({ dueOn: civilDate }),
					response: installmentResponse,
				},
			},
			(request) =>
				installments.changeDueDate(
					ctxOf(request),
					request.params.id,
					request.body.dueOn,
				),
		);

		app.post(
			"/installments/:id/cancel",
			{
				schema: {
					operationId: "cancelInstallment",
					summary: "Deixa de cobrar o que falta de uma parcela",
					params: idParams,
					body: reasonBody,
					response: installmentResponse,
				},
			},
			(request) =>
				installments.cancel(
					ctxOf(request),
					request.params.id,
					request.body.reason,
				),
		);

		app.post(
			"/installments/:id/payments",
			{
				schema: {
					operationId: "registerPayment",
					summary: "Registra um pagamento, inteiro ou parcial",
					params: idParams,
					body: z.object({
						idempotencyKey,
						amountCents: positiveCents,
						receivedOn: civilDate,
						method: z.enum(paymentMethods),
						notes: notes.default(null),
					}),
					response: {
						201: z.object({ payment: paymentBase, installment }),
						...errorResponses,
					},
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(
						await installments.registerPayment(
							ctxOf(request),
							request.params.id,
							request.body,
						),
					),
		);

		app.get(
			"/payments",
			{
				schema: {
					operationId: "listPayments",
					summary: "Pagamentos recebidos, inclusive os estornados",
					querystring: pageQuery.extend({
						...byPeriod,
						clientId: z.uuid().optional(),
					}),
					response: {
						200: pageOf(
							paymentBase.extend({
								installmentId: z.uuid(),
								agreementId: z.uuid(),
								clientId: z.uuid(),
								caseId: z.uuid().nullable(),
								...names,
								description: z.string(),
							}),
						),
						...errorResponses,
					},
				},
			},
			(request) => installments.listPayments(ctxOf(request), request.query),
		);

		app.post(
			"/payments/:id/reverse",
			{
				schema: {
					operationId: "reversePayment",
					summary: "Estorna um pagamento e reabre a parcela",
					params: idParams,
					body: reasonBody,
					response: installmentResponse,
				},
			},
			(request) =>
				installments.reversePayment(
					ctxOf(request),
					request.params.id,
					request.body.reason,
				),
		);

		app.get(
			"/expenses",
			{
				schema: {
					operationId: "listExpenses",
					summary: "Despesas, inclusive as canceladas",
					querystring: pageQuery.extend({
						...byClientAndCase,
						...byPeriod,
						reimbursable: z.stringbool().optional(),
					}),
					response: { 200: pageOf(expense), ...errorResponses },
				},
			},
			(request) => expenses.list(ctxOf(request), request.query),
		);

		app.post(
			"/expenses",
			{
				schema: {
					operationId: "registerExpense",
					summary: "Registra uma despesa",
					body: z.object({
						idempotencyKey,
						description,
						amountCents: positiveCents,
						spentOn: civilDate,
						clientId: z.uuid().nullable().default(null),
						caseId: z.uuid().nullable().default(null),
						reimbursable: z.boolean().default(false),
					}),
					response: { 201: expense, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await expenses.register(ctxOf(request), request.body)),
		);

		app.post(
			"/expenses/:id/cancel",
			{
				schema: {
					operationId: "cancelExpense",
					summary: "Cancela uma despesa lançada por engano",
					params: idParams,
					body: reasonBody,
					response: { 200: expense, ...errorResponses },
				},
			},
			(request) =>
				expenses.cancel(ctxOf(request), request.params.id, request.body.reason),
		);
	};
}
