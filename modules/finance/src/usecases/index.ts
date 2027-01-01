import { createAgreementUseCases } from "./agreements/index.ts";
import { createExpenseUseCases } from "./expenses/index.ts";
import type { FinanceUseCaseDeps } from "./finance-deps.ts";
import { createInstallmentUseCases } from "./installments/index.ts";
import { createPaymentUseCases } from "./payments/index.ts";
import { createSummaryUseCases } from "./summary/index.ts";

export function createFinanceUseCases(deps: FinanceUseCaseDeps) {
	return {
		...createSummaryUseCases(deps),
		...createAgreementUseCases(deps),
		...createInstallmentUseCases(deps),
		...createPaymentUseCases(deps),
		...createExpenseUseCases(deps),
	};
}

export type FinanceUseCases = ReturnType<typeof createFinanceUseCases>;
