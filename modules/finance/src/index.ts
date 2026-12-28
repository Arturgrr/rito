import type { CasesApi, ClientsApi, FinanceApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { financeTools } from "./agent-tools.ts";
import { createFinanceService } from "./core/finance-service.ts";
import { financeRoutes } from "./http/routes.ts";

export interface FinanceDeps {
	clients: ClientsApi;
	cases: CasesApi;
}

export const financeModule = {
	database: { name: "finance" },
	env: z.object({}),
	create({ db, deps, logger }) {
		const service = createFinanceService({ db, logger, ...deps });
		return {
			api: service.installments.api,
			routes: { finance: financeRoutes(service) },
			jobs: [
				{
					name: "extend-monthly-agreements",
					cron: "20 3 * * *",
					run: (ctx) => service.agreements.extendMonthly(ctx),
				},
			],
			agentTools: financeTools(service),
		};
	},
} satisfies ModuleDefinition<ModuleDb, z.ZodObject, FinanceDeps, FinanceApi>;
