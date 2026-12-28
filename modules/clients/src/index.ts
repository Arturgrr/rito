import type { ClientsApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { clientTools } from "./agent-tools.ts";
import { createClientService } from "./core/client-service.ts";
import { clientsRoutes } from "./http/routes.ts";

export type ClientsDeps = Record<never, never>;

export const clientsModule = {
	database: { name: "clients" },
	env: z.object({}),
	create({ db }) {
		const service = createClientService({ db });
		return {
			api: service.api,
			routes: clientsRoutes(service),
			agentTools: clientTools(service),
		};
	},
} satisfies ModuleDefinition<ModuleDb, z.ZodObject, ClientsDeps, ClientsApi>;
