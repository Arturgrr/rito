import type { CasesApi, ClientsApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { caseTools } from "./agent-tools.ts";
import { clientTools } from "./clients/agent-tools.ts";
import { createClientService } from "./clients/core/client-service.ts";
import { clientsRoutes } from "./clients/http/routes.ts";
import { createCaseService } from "./core/case-service.ts";
import { casesRoutes } from "./http/routes.ts";

/** Clientes, casos, processos, andamentos e notas. */
export const casesModule = {
	database: {
		name: "cases",
		agentInsertable: { notes: "author_kind = 'agent'" },
		auditSubjects: { client: "clients" },
	},
	env: z.object({}),
	create({ db, logger }) {
		const clients = createClientService({ db });
		const cases = createCaseService({ db, clients: clients.api, logger });
		return {
			api: { cases: cases.api, clients: clients.api },
			routes: { clients: clientsRoutes(clients), cases: casesRoutes(cases) },
			agentTools: [...clientTools(clients), ...caseTools(cases)],
		};
	},
} satisfies ModuleDefinition<
	ModuleDb,
	z.ZodObject,
	Record<never, never>,
	{ cases: CasesApi; clients: ClientsApi }
>;
