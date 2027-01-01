import {
	civilDate,
	ctxOf,
	errorResponses,
	pageOf,
	pageQuery,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListAuditEntriesUseCase } from "../../../usecases/audit/listAuditEntries-usecase.ts";

const actorKind = z.enum(["user", "agent", "system"]);

const auditEntry = z.object({
	id: z.uuid(),
	occurredAt: z.iso.datetime(),
	module: z.string(),
	action: z.string(),
	entityType: z.string(),
	entityId: z.string().nullable(),
	summary: z.string(),
	requestId: z.string(),
	actorKind: actorKind.describe("`agent` é ação feita por agente de IA"),
	actorUserId: z
		.uuid()
		.nullable()
		.describe("Em ação de agente, a pessoa que o autorizou"),
	agentClientId: z.string().nullable(),
	systemJob: z.string().nullable(),
});

const text = z.string().trim().min(1).max(200);

export function listAuditEntriesController(
	useCase: ListAuditEntriesUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/entries",
			{
				schema: {
					operationId: "listAuditEntries",
					summary: "Trilha do que foi feito no Rito, da mais recente à antiga",
					description:
						"Só para dono e administrador. `from` e `to` são dias no fuso de São Paulo, os dois incluídos.",
					querystring: pageQuery.extend({
						from: civilDate.optional(),
						to: civilDate.optional(),
						actorKind: actorKind.optional(),
						actorUserId: z.uuid().optional(),
						module: text.optional(),
						entityType: text.optional(),
						entityId: text.optional(),
					}),
					response: { 200: pageOf(auditEntry), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query),
		);
	};
}
