import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { FinanceUseCases } from "../../usecases/index.ts";
import { chargeSuccessFeeController } from "../controllers/agreements/chargeSuccessFee-controller.ts";
import { closeFeeAgreementController } from "../controllers/agreements/closeFeeAgreement-controller.ts";
import { createFeeAgreementController } from "../controllers/agreements/createFeeAgreement-controller.ts";
import { getFeeAgreementController } from "../controllers/agreements/getFeeAgreement-controller.ts";
import { listFeeAgreementsController } from "../controllers/agreements/listFeeAgreements-controller.ts";
import { previewFeeAgreementClosingController } from "../controllers/agreements/previewFeeAgreementClosing-controller.ts";
import { updateFeeAgreementController } from "../controllers/agreements/updateFeeAgreement-controller.ts";
import { cancelExpenseController } from "../controllers/expenses/cancelExpense-controller.ts";
import { listExpensesController } from "../controllers/expenses/listExpenses-controller.ts";
import { registerExpenseController } from "../controllers/expenses/registerExpense-controller.ts";
import { cancelInstallmentController } from "../controllers/installments/cancelInstallment-controller.ts";
import { changeInstallmentDueDateController } from "../controllers/installments/changeInstallmentDueDate-controller.ts";
import { listInstallmentsController } from "../controllers/installments/listInstallments-controller.ts";
import { listPaymentsController } from "../controllers/payments/listPayments-controller.ts";
import { registerPaymentController } from "../controllers/payments/registerPayment-controller.ts";
import { reversePaymentController } from "../controllers/payments/reversePayment-controller.ts";
import { getFinanceSummaryController } from "../controllers/summary/getFinanceSummary-controller.ts";

export function financeRoutes(
	useCases: FinanceUseCases,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.register(getFinanceSummaryController(useCases.getFinanceSummary));
		app.register(listFeeAgreementsController(useCases.listFeeAgreements));
		app.register(createFeeAgreementController(useCases.createFeeAgreement));
		app.register(getFeeAgreementController(useCases.getFeeAgreement));
		app.register(updateFeeAgreementController(useCases.updateFeeAgreement));
		app.register(chargeSuccessFeeController(useCases.chargeSuccessFee));
		app.register(
			previewFeeAgreementClosingController(useCases.previewFeeAgreementClosing),
		);
		app.register(closeFeeAgreementController(useCases.closeFeeAgreement));
		app.register(listInstallmentsController(useCases.listInstallments));
		app.register(
			changeInstallmentDueDateController(useCases.changeInstallmentDueDate),
		);
		app.register(cancelInstallmentController(useCases.cancelInstallment));
		app.register(registerPaymentController(useCases.registerPayment));
		app.register(listPaymentsController(useCases.listPayments));
		app.register(reversePaymentController(useCases.reversePayment));
		app.register(listExpensesController(useCases.listExpenses));
		app.register(registerExpenseController(useCases.registerExpense));
		app.register(cancelExpenseController(useCases.cancelExpense));
	};
}
