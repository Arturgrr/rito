import { courtSource } from "@rito/contracts";
import { civilDate, ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GetCourtSyncStatusUseCase } from "../../../usecases/court-sync/getCourtSyncStatus-usecase.ts";

const instant = z.iso.datetime({ offset: true });
const syncState = z.enum(["ok", "late", "failing", "never_ran"]);

const syncOverview = z.object({
	/** `proceedings_only`: sem OAB cadastrada, publicação de processo não cadastrado não aparece. */
	coverage: z.enum(["oab", "proceedings_only", "none"]),
	sources: z.array(
		z.object({
			source: courtSource,
			status: syncState,
			lastSuccessAt: instant.nullable(),
			detail: z.string().nullable(),
		}),
	),
	targets: z.array(
		z.object({
			id: z.uuid(),
			source: courtSource,
			kind: z.enum(["oab", "proceeding"]),
			/** `MG:12345` ou o número CNJ. */
			key: z.string(),
			status: syncState,
			/** Lido desde este dia. Nulo: ainda não foi lido. */
			coveredFrom: civilDate.nullable(),
			/** Último dia até onde não falta nenhum. */
			coveredThrough: civilDate.nullable(),
			/** Dias que o tribunal não entrega. Os outros continuam sendo lidos, inclusive os mais novos. */
			stuckDays: z.array(civilDate),
			lastAttemptAt: instant.nullable(),
			lastSuccessAt: instant.nullable(),
			failingSince: instant.nullable(),
			nextAttemptAt: instant,
			lastError: z.string().nullable(),
		}),
	),
	problems: z.array(
		z.object({
			id: z.uuid(),
			source: courtSource,
			/** `missing`: conhecida que o tribunal deixou de mostrar. `not_yours`: OAB com outra letra e outro nome. */
			kind: z.enum(["unreadable", "missing", "not_yours"]),
			externalKey: z.string(),
			reason: z.string(),
			raw: z.string(),
			foundAt: instant,
		}),
	),
});

export function getCourtSyncStatusController(
	useCase: GetCourtSyncStatusUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/sync",
			{
				schema: {
					operationId: "getCourtSyncStatus",
					summary: "Situação das consultas aos tribunais",
					response: { 200: syncOverview, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request)),
		);
	};
}
