import type { CasesApi, ClientsApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { caseTools } from "./agent-tools.ts";
import { createCaseService } from "./core/case-service.ts";
import { clientsRoutes } from "./http/routes/clients.ts";
import { casesRoutes } from "./http/routes.ts";
import { getClientTool } from "./mcp/tools/getClient-tool.ts";
import { searchClientsTool } from "./mcp/tools/searchClients-tool.ts";
import { createClientUseCases } from "./usecases/clients/index.ts";

/** Clientes, casos, processos, andamentos e notas. */
export const casesModule = {
	database: {
		name: "cases",
		agentInsertable: { notes: "author_kind = 'agent'" },
		auditSubjects: { client: "clients" },
	},
	env: z.object({}),
	create({ db, logger }) {
		const clients = createClientUseCases({ db });
		const clientsApi: ClientsApi = {
			getByIds: (ctx, ids) => clients.getClientSummaries.execute(ctx, ids),
			require: (ctx, id) => clients.getClientSummary.execute(ctx, id),
			getQualification: (ctx, id) =>
				clients.getClientQualification.execute(ctx, id),
			search: (ctx, query, limit) =>
				clients.searchClients.execute(ctx, query, limit),
		};
		const cases = createCaseService({ db, clients: clientsApi, logger });
		return {
			api: { cases: cases.api, clients: clientsApi },
			routes: { clients: clientsRoutes(clients), cases: casesRoutes(cases) },
			agentTools: [
				searchClientsTool(clients.searchClients),
				getClientTool(clients.describeClientForAgent),
				...caseTools(cases),
			],
		};
	},
} satisfies ModuleDefinition<
	ModuleDb,
	z.ZodObject,
	Record<never, never>,
	{ cases: CasesApi; clients: ClientsApi }
>;
