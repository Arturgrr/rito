import type { CasesApi, ClientsApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { casesRoutes } from "./http/routes/cases.ts";
import { clientsRoutes } from "./http/routes/clients.ts";
import { createAgentTools } from "./mcp/index.ts";
import { createPublicApi, createUseCases } from "./usecases/index.ts";

/** Clientes, casos, processos, andamentos e notas. */
export const casesModule = {
	database: {
		name: "cases",
		agentInsertable: { notes: "author_kind = 'agent'" },
		auditSubjects: { client: "clients" },
	},
	env: z.object({}),
	create({ db, logger }) {
		const useCases = createUseCases({ db, logger });
		return {
			api: createPublicApi(useCases),
			routes: {
				clients: clientsRoutes(useCases.clients),
				cases: casesRoutes(useCases),
			},
			agentTools: createAgentTools(useCases),
		};
	},
} satisfies ModuleDefinition<
	ModuleDb,
	z.ZodObject,
	Record<never, never>,
	{ cases: CasesApi; clients: ClientsApi }
>;
