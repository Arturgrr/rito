import {
	AppError,
	assertHuman,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { ExpenseRepository } from "../../repositories/expense-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import { formatCents } from "../money.ts";
import { formatDate } from "../months.ts";
import { toExpenseView } from "./expense-views.ts";

/** Despesa errada é cancelada e lançada de novo; nada some do histórico. */
export class CancelExpenseUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, reason: string) {
		assertHuman(ctx, "expense.cancel");
		assertFinanceAccess(ctx);
		const cancelled = await this.#deps.db.run(ctx, async ({ tx, audit }) => {
			const expenses = new ExpenseRepository(tx);
			const row = await expenses.cancel(id, { at: this.#deps.now(), reason });
			if (!row) {
				if (!(await expenses.exists(id))) throw notFound("Despesa");
				throw new AppError("conflict", "Esta despesa já foi cancelada.");
			}
			await audit({
				action: "expense.cancelled",
				entityType: "expense",
				entityId: id,
				summary: `Despesa de ${formatCents(row.amountCents)}, de ${formatDate(row.spentOn)}, cancelada.`,
			});
			return row;
		});
		return toExpenseView(this.#deps, ctx, cancelled);
	}
}
