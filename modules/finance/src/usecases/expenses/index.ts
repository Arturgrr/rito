import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import { CancelExpenseUseCase } from "./cancelExpense-usecase.ts";
import { ListExpensesUseCase } from "./listExpenses-usecase.ts";
import { RegisterExpenseUseCase } from "./registerExpense-usecase.ts";

export function createExpenseUseCases(deps: FinanceUseCaseDeps) {
	return {
		cancelExpense: new CancelExpenseUseCase(deps),
		listExpenses: new ListExpensesUseCase(deps),
		registerExpense: new RegisterExpenseUseCase(deps),
	};
}
