import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AuditUseCases } from "../../usecases/audit/index.ts";
import { listAuditEntriesController } from "../controllers/audit/listAuditEntries-controller.ts";

export function auditRoutes(useCases: AuditUseCases): FastifyPluginAsyncZod {
	return async (app) => {
		app.register(listAuditEntriesController(useCases.listAuditEntries));
	};
}
