import { createAgreements } from "./agreements.ts";
import { createExpenses } from "./expenses.ts";
import { createInstallments } from "./installments.ts";
import { createShared, type FinanceInput } from "./shared.ts";
import { createSummary } from "./summary.ts";

export function createFinanceService(input: FinanceInput) {
	const shared = createShared(input);
	return {
		today: shared.today,
		agreements: createAgreements(shared),
		installments: createInstallments(shared),
		expenses: createExpenses(shared),
		monthlySummary: createSummary(shared),
	};
}

export type FinanceService = ReturnType<typeof createFinanceService>;
