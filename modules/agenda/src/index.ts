import type { AgendaApi, CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { agendaTools } from "./agent-tools.ts";
import { createAgendaService } from "./core/agenda-service.ts";
import { agendaRoutes } from "./http/routes.ts";

export interface AgendaDeps {
	cases: CasesApi;
}

export const agendaModule = {
	database: {
		name: "agenda",
		agentInsertable: {
			appointments: "status = 'proposed' and proposed_by_client_id is not null",
		},
	},
	env: z.object({}),
	create({ db, deps, logger }) {
		const service = createAgendaService({ db, cases: deps.cases, logger });
		return {
			api: service.api,
			routes: agendaRoutes(service),
			agentTools: agendaTools(service),
		};
	},
} satisfies ModuleDefinition<ModuleDb, z.ZodObject, AgendaDeps, AgendaApi>;
