import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { SyncCourtsNowUseCase } from "../../../usecases/court-sync/syncCourtsNow-usecase.ts";

export function syncCourtsNowController(
	useCase: SyncCourtsNowUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/sync",
			{
				schema: {
					operationId: "syncCourtsNow",
					summary: "Pede uma consulta aos tribunais agora",
					response: {
						202: z.object({ queued: z.literal(true) }),
						...errorResponses,
					},
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request));
				return reply.status(202).send({ queued: true });
			},
		);
	};
}
