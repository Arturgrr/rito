import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import { ListPaymentsUseCase } from "./listPayments-usecase.ts";
import { RegisterPaymentUseCase } from "./registerPayment-usecase.ts";
import { ReversePaymentUseCase } from "./reversePayment-usecase.ts";

export function createPaymentUseCases(deps: FinanceUseCaseDeps) {
	return {
		listPayments: new ListPaymentsUseCase(deps),
		registerPayment: new RegisterPaymentUseCase(deps),
		reversePayment: new ReversePaymentUseCase(deps),
	};
}
