import type { RequestContext } from "@rito/module-kit";
import {
	type ExpenseFilter,
	ExpenseRepository,
} from "../../repositories/expense-repository.ts";
import { assertFinanceAccess, caseVisibilityFor } from "../finance-access.ts";
import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import { toExpenseViews } from "./expense-views.ts";

export class ListExpensesUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		input: ExpenseFilter & { page: number; pageSize: number },
	) {
		assertFinanceAccess(ctx);
		const { page, pageSize, ...filter } = input;
		const visibility = await caseVisibilityFor(this.#deps, ctx);
		const { rows, total } = await this.#deps.db.run(ctx, ({ tx }) =>
			new ExpenseRepository(tx).list(filter, visibility, { page, pageSize }),
		);
		return {
			items: await toExpenseViews(this.#deps, ctx, rows),
			total,
			page,
			pageSize,
		};
	}
}
