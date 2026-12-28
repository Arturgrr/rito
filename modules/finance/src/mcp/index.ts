import type { AgentTool } from "@rito/module-kit";
import type { FinanceUseCases } from "../usecases/index.ts";
import { getFinanceSummaryTool } from "./tools/getFinanceSummary-tool.ts";
import { listReceivablesTool } from "./tools/listReceivables-tool.ts";

export function financeTools(useCases: FinanceUseCases): AgentTool[] {
	return [
		getFinanceSummaryTool(useCases.getFinanceSummary),
		listReceivablesTool(useCases.listReceivablesForAgent),
	];
}
