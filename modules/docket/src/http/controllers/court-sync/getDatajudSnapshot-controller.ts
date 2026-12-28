import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GetDatajudSnapshotUseCase } from "../../../usecases/court-sync/getDatajudSnapshot-usecase.ts";

const instant = z.iso.datetime({ offset: true });

const datajudView = z.object({
	proceedingId: z.uuid(),
	found: z.boolean(),
	className: z.string().nullable(),
	court: z.string().nullable(),
	secrecyLevel: z.number().int().nullable(),
	movementCount: z.number().int(),
	latestMovementAt: instant.nullable(),
	/** Data que o próprio DataJud declara. Costuma estar semanas atrás do processo real. */
	sourceUpdatedAt: instant.nullable(),
	checkedAt: instant,
});

export function getDatajudSnapshotController(
	useCase: GetDatajudSnapshotUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/datajud/:id",
			{
				schema: {
					operationId: "getDatajudSnapshot",
					summary: "O que o DataJud sabe de um processo, e de quando é o dado",
					params: idParams,
					response: { 200: datajudView, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
