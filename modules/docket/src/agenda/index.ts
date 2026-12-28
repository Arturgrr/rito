import type { AgendaApi, CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { Logger, ModuleInstance } from "@rito/module-kit";
import { agendaTools } from "./agent-tools.ts";
import { createAgendaService } from "./core/agenda-service.ts";
import { agendaRoutes } from "./http/routes.ts";

export function createAgenda(input: {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}) {
	const service = createAgendaService(input);
	return {
		api: service.api,
		routes: { agenda: agendaRoutes(service) },
		agentTools: agendaTools(service),
	} satisfies ModuleInstance<AgendaApi>;
}
