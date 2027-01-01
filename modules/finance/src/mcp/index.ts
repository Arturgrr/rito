import type { AgentTool } from "@rito/module-kit";
import type { FinanceUseCases } from "../usecases/index.ts";
import { getFinanceSummaryTool } from "./tools/getFinanceSummary-tool.ts";
import { listExpensesTool } from "./tools/listExpenses-tool.ts";
import { listFeeAgreementsTool } from "./tools/listFeeAgreements-tool.ts";
import { listPaymentsTool } from "./tools/listPayments-tool.ts";
import { listReceivablesTool } from "./tools/listReceivables-tool.ts";

export function financeTools(useCases: FinanceUseCases): AgentTool[] {
	return [
		getFinanceSummaryTool(useCases.getFinanceSummary),
		listReceivablesTool(useCases.listReceivablesForAgent),
		listPaymentsTool(useCases.listPayments),
		listExpensesTool(useCases.listExpenses),
		listFeeAgreementsTool(useCases.listFeeAgreements),
	];
}
