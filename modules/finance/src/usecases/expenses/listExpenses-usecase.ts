import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import {
	type ExpenseFilter,
	ExpenseRepository,
} from "../../repositories/expense-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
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
		assertNotAgent(ctx, "expense.list");
		assertFinanceAccess(ctx);
		const { page, pageSize, ...filter } = input;
		const { rows, total } = await this.#deps.db.run(ctx, ({ tx }) =>
			new ExpenseRepository(tx).list(filter, { page, pageSize }),
		);
		return {
			items: await toExpenseViews(this.#deps, ctx, rows),
			total,
			page,
			pageSize,
		};
	}
}
