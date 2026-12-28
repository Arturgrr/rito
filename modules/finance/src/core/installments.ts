import type { FinanceApi } from "@rito/contracts";
import type { Transaction } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertNotAgent,
	type CivilDate,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import {
	and,
	asc,
	count,
	desc,
	eq,
	gte,
	isNotNull,
	isNull,
	lt,
	lte,
	max,
	type SQL,
} from "drizzle-orm";
import {
	agreements,
	installments,
	type paymentMethods,
	payments,
} from "../persistence/schema.ts";
import { formatCents } from "./money.ts";
import { assertPastOrToday, assertPlausible, formatDate } from "./months.ts";
import { assertFinanceAccess, type Shared, textFor } from "./shared.ts";

type Installment = typeof installments.$inferSelect;
type Payment = typeof payments.$inferSelect;
type AgreementInfo = Pick<
	typeof agreements.$inferSelect,
	"clientId" | "caseId" | "description"
>;

export const openWhere = () =>
	and(isNull(installments.cancelledAt), isNull(installments.paidOn));

/** Vence hoje ainda está em dia; atrasa a partir de amanhã. */
export const overdueWhere = (today: CivilDate) =>
	and(openWhere(), lt(installments.dueOn, today));

export type InstallmentFilter = "receivable" | "overdue" | "paid" | "cancelled";

export interface NewPayment {
	/** Gerado pela tela a cada formulário: reenviar o mesmo não recebe duas vezes. */
	idempotencyKey: string;
	amountCents: number;
	receivedOn: CivilDate;
	method: (typeof paymentMethods)[number];
	notes: string | null;
}

const withAgreement = {
	installment: installments,
	agreement: {
		clientId: agreements.clientId,
		caseId: agreements.caseId,
		description: agreements.description,
	},
};

export function createInstallments(shared: Shared) {
	const { db } = shared;

	async function receivables(
		ctx: RequestContext,
		until: CivilDate,
		extra?: SQL,
	) {
		assertFinanceAccess(ctx);
		const seesCase = await shared.caseFilter(ctx);
		const rows = await db.run(ctx, ({ tx }) =>
			tx
				.select(withAgreement)
				.from(installments)
				.innerJoin(agreements, eq(agreements.id, installments.agreementId))
				.where(
					and(
						openWhere(),
						lte(installments.dueOn, until),
						seesCase(agreements.caseId),
						extra,
					),
				)
				.orderBy(asc(installments.dueOn), asc(installments.id)),
		);
		const today = shared.today();
		return rows.map(({ installment, agreement }) => {
			const view = installmentView(installment, agreement, today);
			return { ...view, description: textFor(ctx, view.description) };
		});
	}

	/** Todo pagamento, estorno e cancelamento passa por esta trava, então a soma nunca disputa. */
	async function lock(tx: Transaction, id: string): Promise<Installment> {
		const [row] = await tx
			.select()
			.from(installments)
			.where(eq(installments.id, id))
			.for("update");
		if (!row) throw notFound("Parcela");
		return row;
	}

	async function savePaid(
		tx: Transaction,
		installment: Installment,
		paidCents: number,
	) {
		let paidOn: CivilDate | null = null;
		if (paidCents === installment.amountCents) {
			const [last] = await tx
				.select({ on: max(payments.receivedOn) })
				.from(payments)
				.where(
					and(
						eq(payments.installmentId, installment.id),
						isNull(payments.reversedAt),
					),
				);
			paidOn = last?.on ?? null;
		}
		await tx
			.update(installments)
			.set({ paidCents, paidOn })
			.where(eq(installments.id, installment.id));
	}

	function assertOpen(installment: Installment) {
		if (installment.cancelledAt) {
			throw new AppError("conflict", "Esta parcela foi cancelada.");
		}
		if (installment.paidOn) {
			throw new AppError("conflict", "Esta parcela já está paga.");
		}
	}

	async function getInstallment(ctx: RequestContext, id: string) {
		const [row] = await db.run(ctx, ({ tx }) =>
			tx
				.select(withAgreement)
				.from(installments)
				.innerJoin(agreements, eq(agreements.id, installments.agreementId))
				.where(eq(installments.id, id)),
		);
		if (!row) throw notFound("Parcela");
		const [named] = await shared.withNames(ctx, [
			installmentView(row.installment, row.agreement, shared.today()),
		]);
		if (!named) throw notFound("Parcela");
		return named;
	}

	const api: FinanceApi = {
		async listReceivables(ctx, { until }) {
			const rows = await receivables(ctx, until);
			return rows.map((row) => ({
				id: row.id,
				clientId: row.clientId,
				caseId: row.caseId,
				description: row.description,
				amountCents: row.amountCents,
				paidCents: row.paidCents,
				dueOn: row.dueOn,
				paidOn: row.paidOn,
			}));
		},
	};

	return {
		api,

		async receivablesWithNames(
			ctx: RequestContext,
			input: { until: CivilDate; overdueOnly: boolean },
		) {
			return shared.withNames(
				ctx,
				await receivables(
					ctx,
					input.until,
					input.overdueOnly ? overdueWhere(shared.today()) : undefined,
				),
			);
		},

		async list(
			ctx: RequestContext,
			filter: {
				status?: InstallmentFilter;
				clientId?: string;
				caseId?: string;
				from?: CivilDate;
				to?: CivilDate;
				page: number;
				pageSize: number;
			},
		) {
			assertNotAgent(ctx, "installment.list");
			assertFinanceAccess(ctx);
			const { page, pageSize } = filter;
			const today = shared.today();
			const byStatus = {
				receivable: openWhere,
				overdue: () => overdueWhere(today),
				paid: () => isNotNull(installments.paidOn),
				cancelled: () => isNotNull(installments.cancelledAt),
			};
			const where = and(
				filter.status ? byStatus[filter.status]() : undefined,
				filter.clientId ? eq(agreements.clientId, filter.clientId) : undefined,
				filter.caseId ? eq(agreements.caseId, filter.caseId) : undefined,
				filter.from ? gte(installments.dueOn, filter.from) : undefined,
				filter.to ? lte(installments.dueOn, filter.to) : undefined,
			);
			const { rows, total } = await db.run(ctx, async ({ tx }) => {
				const [counted] = await tx
					.select({ total: count() })
					.from(installments)
					.innerJoin(agreements, eq(agreements.id, installments.agreementId))
					.where(where);
				const rows = await tx
					.select(withAgreement)
					.from(installments)
					.innerJoin(agreements, eq(agreements.id, installments.agreementId))
					.where(where)
					.orderBy(asc(installments.dueOn), asc(installments.id))
					.limit(pageSize)
					.offset((page - 1) * pageSize);
				return { rows, total: counted?.total ?? 0 };
			});
			const items = await shared.withNames(
				ctx,
				rows.map(({ installment, agreement }) =>
					installmentView(installment, agreement, today),
				),
			);
			return { items, total, page, pageSize };
		},

		async changeDueDate(ctx: RequestContext, id: string, dueOn: CivilDate) {
			assertHuman(ctx, "installment.change_due_date");
			assertFinanceAccess(ctx);
			assertPlausible(dueOn, shared.today());
			await db.run(ctx, async ({ tx, audit }) => {
				const before = await lock(tx, id);
				assertOpen(before);
				await tx
					.update(installments)
					.set({ dueOn })
					.where(eq(installments.id, id));
				await audit({
					action: "installment.due_date_changed",
					entityType: "installment",
					entityId: id,
					summary: `Vencimento de ${formatDate(before.dueOn)} mudou para ${formatDate(dueOn)}.`,
				});
			});
			return getInstallment(ctx, id);
		},

		/** Perdoa o que falta. O que já foi pago continua recebido. */
		async cancel(ctx: RequestContext, id: string, reason: string) {
			assertHuman(ctx, "installment.cancel");
			assertFinanceAccess(ctx);
			await db.run(ctx, async ({ tx, audit }) => {
				const before = await lock(tx, id);
				assertOpen(before);
				await tx
					.update(installments)
					.set({ cancelledAt: shared.now(), cancelReason: reason })
					.where(eq(installments.id, id));
				await audit({
					action: "installment.cancelled",
					entityType: "installment",
					entityId: id,
					summary: `Parcela cancelada; ${formatCents(before.amountCents - before.paidCents)} deixou de ser cobrado.`,
				});
			});
			return getInstallment(ctx, id);
		},

		/** Reenvio com a mesma chave devolve o pagamento original, mesmo que ele já tenha sido estornado. */
		async registerPayment(ctx: RequestContext, id: string, data: NewPayment) {
			assertHuman(ctx, "payment.register");
			assertFinanceAccess(ctx);
			const { userId } = ctx.actor;
			assertPastOrToday(data.receivedOn, shared.today());
			const payment = await db.run(ctx, async ({ tx, audit }) => {
				const before = await lock(tx, id);
				const [earlier] = await tx
					.select()
					.from(payments)
					.where(eq(payments.idempotencyKey, data.idempotencyKey));
				if (earlier) {
					if (isSamePayment(earlier, id, data)) return earlier;
					throw keyReused();
				}
				assertOpen(before);
				const open = before.amountCents - before.paidCents;
				if (data.amountCents > open) {
					throw new AppError(
						"unprocessable",
						`O valor passa do que falta nesta parcela (${formatCents(open)}).`,
						{ openCents: open },
					);
				}
				const [created] = await tx
					.insert(payments)
					.values({
						...data,
						tenantId: ctx.tenantId,
						installmentId: id,
						createdByUserId: userId,
					})
					// A trava é por parcela: a mesma chave em outra parcela, ao mesmo tempo, só para aqui.
					.onConflictDoNothing({
						target: [payments.tenantId, payments.idempotencyKey],
					})
					.returning();
				if (!created) throw keyReused();
				await savePaid(tx, before, before.paidCents + data.amountCents);
				await audit({
					action: "payment.registered",
					entityType: "payment",
					entityId: created.id,
					summary: `Pagamento de ${formatCents(data.amountCents)} recebido em ${formatDate(data.receivedOn)}.`,
				});
				return created;
			});
			return {
				payment: paymentView(payment),
				installment: await getInstallment(ctx, id),
			};
		},

		async reversePayment(ctx: RequestContext, id: string, reason: string) {
			assertHuman(ctx, "payment.reverse");
			assertFinanceAccess(ctx);
			const { userId } = ctx.actor;
			const installmentId = await db.run(ctx, async ({ tx, audit }) => {
				const [found] = await tx
					.select({ installmentId: payments.installmentId })
					.from(payments)
					.where(eq(payments.id, id));
				if (!found) throw notFound("Pagamento");
				const installment = await lock(tx, found.installmentId);
				const [reversed] = await tx
					.update(payments)
					.set({
						reversedAt: shared.now(),
						reversedByUserId: userId,
						reversalReason: reason,
					})
					.where(and(eq(payments.id, id), isNull(payments.reversedAt)))
					.returning();
				if (!reversed) {
					throw new AppError("conflict", "Este pagamento já foi estornado.");
				}
				await savePaid(
					tx,
					installment,
					installment.paidCents - reversed.amountCents,
				);
				await audit({
					action: "payment.reversed",
					entityType: "payment",
					entityId: id,
					summary: `Pagamento de ${formatCents(reversed.amountCents)}, de ${formatDate(reversed.receivedOn)}, estornado.`,
				});
				return installment.id;
			});
			return getInstallment(ctx, installmentId);
		},

		async listPayments(
			ctx: RequestContext,
			filter: {
				from?: CivilDate;
				to?: CivilDate;
				clientId?: string;
				page: number;
				pageSize: number;
			},
		) {
			assertNotAgent(ctx, "payment.list");
			assertFinanceAccess(ctx);
			const { page, pageSize } = filter;
			const where = and(
				filter.from ? gte(payments.receivedOn, filter.from) : undefined,
				filter.to ? lte(payments.receivedOn, filter.to) : undefined,
				filter.clientId ? eq(agreements.clientId, filter.clientId) : undefined,
			);
			const { rows, total } = await db.run(ctx, async ({ tx }) => {
				const [counted] = await tx
					.select({ total: count() })
					.from(payments)
					.innerJoin(installments, eq(installments.id, payments.installmentId))
					.innerJoin(agreements, eq(agreements.id, installments.agreementId))
					.where(where);
				const rows = await tx
					.select({ ...withAgreement, payment: payments })
					.from(payments)
					.innerJoin(installments, eq(installments.id, payments.installmentId))
					.innerJoin(agreements, eq(agreements.id, installments.agreementId))
					.where(where)
					.orderBy(desc(payments.receivedOn), desc(payments.id))
					.limit(pageSize)
					.offset((page - 1) * pageSize);
				return { rows, total: counted?.total ?? 0 };
			});
			const items = await shared.withNames(
				ctx,
				rows.map(({ payment, installment, agreement }) => ({
					...paymentView(payment),
					installmentId: installment.id,
					agreementId: installment.agreementId,
					clientId: agreement.clientId,
					caseId: agreement.caseId,
					description: describe(installment, agreement),
				})),
			);
			return { items, total, page, pageSize };
		},
	};
}

function isSamePayment(
	earlier: Payment,
	installmentId: string,
	data: NewPayment,
): boolean {
	return (
		earlier.installmentId === installmentId &&
		earlier.amountCents === data.amountCents &&
		earlier.receivedOn === data.receivedOn &&
		earlier.method === data.method &&
		earlier.notes === data.notes
	);
}

function keyReused(): AppError {
	return new AppError(
		"conflict",
		"Este envio já registrou outro pagamento. Atualize a tela antes de lançar de novo.",
	);
}

export function paymentView(payment: Payment) {
	return {
		id: payment.id,
		amountCents: payment.amountCents,
		receivedOn: payment.receivedOn,
		method: payment.method,
		notes: payment.notes,
		reversedAt: payment.reversedAt?.toISOString() ?? null,
		reversalReason: payment.reversalReason,
	};
}

function describe(installment: Installment, agreement: AgreementInfo): string {
	return installment.label
		? `${agreement.description} (${installment.label})`
		: agreement.description;
}

export function installmentView(
	installment: Installment,
	agreement: AgreementInfo,
	today: CivilDate,
) {
	return {
		id: installment.id,
		agreementId: installment.agreementId,
		clientId: agreement.clientId,
		caseId: agreement.caseId,
		description: describe(installment, agreement),
		number: installment.number,
		amountCents: installment.amountCents,
		paidCents: installment.paidCents,
		openCents: installment.cancelledAt
			? 0
			: installment.amountCents - installment.paidCents,
		dueOn: installment.dueOn,
		paidOn: installment.paidOn,
		status: statusOf(installment, today),
		cancelReason: installment.cancelReason,
	};
}

function statusOf(installment: Installment, today: CivilDate) {
	if (installment.cancelledAt) return "cancelled" as const;
	if (installment.paidOn) return "paid" as const;
	return installment.dueOn < today ? ("overdue" as const) : ("open" as const);
}
