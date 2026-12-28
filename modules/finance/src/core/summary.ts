import type { RequestContext } from "@rito/module-kit";
import { and, between, eq, isNull, lte, type SQL, sql } from "drizzle-orm";
import {
	agreements,
	expenses,
	installments,
	payments,
} from "../database/schema/index.ts";
import { overdueWhere } from "./installments.ts";
import { centsFromSql } from "./money.ts";
import { monthBounds } from "./months.ts";
import { assertFinanceAccess, type Shared } from "./shared.ts";

const total = (value: SQL, where?: SQL) =>
	(where
		? sql`coalesce(sum(${value}) filter (where ${where}), 0)`
		: sql`coalesce(sum(${value}), 0)`
	).mapWith(centsFromSql);

export function createSummary(shared: Shared) {
	/**
	 * - recebido: pagamentos do mês, sem os estornados, de qualquer parcela;
	 * - previsto: valor cheio das parcelas que vencem no mês, pagas ou não (da cancelada, só o que foi pago);
	 * - atrasado: saldo do que venceu até o fim do mês, inclusive de meses anteriores, e hoje já passou.
	 */
	return async function monthlySummary(ctx: RequestContext, month?: string) {
		assertFinanceAccess(ctx);
		const today = shared.today();
		const chosen = month ?? today.slice(0, 7);
		const { first, last } = monthBounds(chosen);
		const seesCase = await shared.caseFilter(ctx);
		return shared.db.run(ctx, async ({ tx }) => {
			const [received] = await tx
				.select({ cents: total(sql`${payments.amountCents}`) })
				.from(payments)
				.innerJoin(installments, eq(installments.id, payments.installmentId))
				.innerJoin(agreements, eq(agreements.id, installments.agreementId))
				.where(
					and(
						isNull(payments.reversedAt),
						between(payments.receivedOn, first, last),
						seesCase(agreements.caseId),
					),
				);
			const [due] = await tx
				.select({
					expectedCents: total(
						sql`case when ${installments.cancelledAt} is null then ${installments.amountCents} else ${installments.paidCents} end`,
						between(installments.dueOn, first, last),
					),
					overdueCents: total(
						sql`${installments.amountCents} - ${installments.paidCents}`,
						overdueWhere(today),
					),
				})
				.from(installments)
				.innerJoin(agreements, eq(agreements.id, installments.agreementId))
				.where(and(lte(installments.dueOn, last), seesCase(agreements.caseId)));
			const [spent] = await tx
				.select({
					expensesCents: total(sql`${expenses.amountCents}`),
					reimbursableCents: total(
						sql`${expenses.amountCents}`,
						eq(expenses.reimbursable, true),
					),
				})
				.from(expenses)
				.where(
					and(
						isNull(expenses.cancelledAt),
						between(expenses.spentOn, first, last),
						seesCase(expenses.caseId),
					),
				);
			return {
				month: chosen,
				receivedCents: received?.cents ?? 0,
				expectedCents: due?.expectedCents ?? 0,
				overdueCents: due?.overdueCents ?? 0,
				expensesCents: spent?.expensesCents ?? 0,
				reimbursableExpensesCents: spent?.reimbursableCents ?? 0,
			};
		});
	};
}
