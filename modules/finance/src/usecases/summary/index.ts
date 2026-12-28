import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import { GetFinanceSummaryUseCase } from "./getFinanceSummary-usecase.ts";

export function createSummaryUseCases(deps: FinanceUseCaseDeps) {
	return {
		getFinanceSummary: new GetFinanceSummaryUseCase(deps),
	};
}
