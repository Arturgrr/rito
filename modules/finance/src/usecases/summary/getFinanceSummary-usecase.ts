import type { RequestContext } from "@rito/module-kit";
import { ExpenseRepository } from "../../repositories/expense-repository.ts";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { PaymentRepository } from "../../repositories/payment-repository.ts";
import { assertFinanceAccess, caseVisibilityFor } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { monthBounds } from "../months.ts";

/**
 * - recebido: pagamentos do mês, sem os estornados, de qualquer parcela;
 * - previsto: valor cheio das parcelas que vencem no mês, pagas ou não (da cancelada, só o que foi pago);
 * - atrasado: saldo do que venceu até o fim do mês, inclusive de meses anteriores, e hoje já passou.
 */
export class GetFinanceSummaryUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, month?: string) {
		assertFinanceAccess(ctx);
		const today = todayOf(this.#deps);
		const chosen = month ?? today.slice(0, 7);
		const bounds = monthBounds(chosen);
		const visibility = await caseVisibilityFor(this.#deps, ctx);
		return this.#deps.db.run(ctx, async ({ tx }) => {
			const receivedCents = await new PaymentRepository(tx).sumReceived(
				bounds,
				visibility,
			);
			const due = await new InstallmentRepository(tx).sumDue(
				bounds,
				today,
				visibility,
			);
			const spent = await new ExpenseRepository(tx).sumSpent(
				bounds,
				visibility,
			);
			return {
				month: chosen,
				receivedCents,
				expectedCents: due.expectedCents,
				overdueCents: due.overdueCents,
				expensesCents: spent.expensesCents,
				reimbursableExpensesCents: spent.reimbursableCents,
			};
		});
	}
}
