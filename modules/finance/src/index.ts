import type { CasesApi, ClientsApi, FinanceApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { financeRoutes } from "./http/routes/finance.ts";
import { extendMonthlyAgreementsJob } from "./jobs/extend-monthly-agreements.ts";
import { financeTools } from "./mcp/index.ts";
import { createFinanceUseCases } from "./usecases/index.ts";

export interface FinanceDeps {
	clients: ClientsApi;
	cases: CasesApi;
}

/** Honorários, parcelas, pagamentos e despesas. */
export const financeModule = {
	database: { name: "finance" },
	env: z.object({}),
	create({ db, deps, logger }) {
		const useCases = createFinanceUseCases({
			db,
			logger,
			...deps,
			now: () => new Date(),
		});
		return {
			api: {
				listReceivables: (ctx, input) =>
					useCases.listReceivables.execute(ctx, input),
			},
			routes: { finance: financeRoutes(useCases) },
			jobs: [extendMonthlyAgreementsJob(useCases.extendMonthlyAgreements)],
			agentTools: financeTools(useCases),
		};
	},
} satisfies ModuleDefinition<ModuleDb, z.ZodObject, FinanceDeps, FinanceApi>;
