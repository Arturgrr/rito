import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import { CancelInstallmentUseCase } from "./cancelInstallment-usecase.ts";
import { ChangeInstallmentDueDateUseCase } from "./changeInstallmentDueDate-usecase.ts";
import { ListInstallmentsUseCase } from "./listInstallments-usecase.ts";
import { ListReceivablesUseCase } from "./listReceivables-usecase.ts";
import { ListReceivablesForAgentUseCase } from "./listReceivablesForAgent-usecase.ts";

export function createInstallmentUseCases(deps: FinanceUseCaseDeps) {
	return {
		cancelInstallment: new CancelInstallmentUseCase(deps),
		changeInstallmentDueDate: new ChangeInstallmentDueDateUseCase(deps),
		listInstallments: new ListInstallmentsUseCase(deps),
		listReceivables: new ListReceivablesUseCase(deps),
		listReceivablesForAgent: new ListReceivablesForAgentUseCase(deps),
	};
}
