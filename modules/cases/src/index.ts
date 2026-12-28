import type { CasesApi, ClientsApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { caseTools } from "./agent-tools.ts";
import { createCaseService } from "./core/case-service.ts";
import { casesRoutes } from "./http/routes.ts";

export interface CasesDeps {
	clients: ClientsApi;
}

export const casesModule = {
	database: {
		name: "cases",
		agentInsertable: { notes: "author_kind = 'agent'" },
	},
	env: z.object({}),
	create({ db, deps, logger }) {
		const service = createCaseService({ db, clients: deps.clients, logger });
		return {
			api: service.api,
			routes: casesRoutes(service),
			agentTools: caseTools(service),
		};
	},
} satisfies ModuleDefinition<ModuleDb, z.ZodObject, CasesDeps, CasesApi>;
