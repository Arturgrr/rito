import {
	ctxOf,
	errorResponses,
	idParams,
	pageOf,
	pageQuery,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GetCaseTimelineUseCase } from "../../../usecases/cases/getCaseTimeline-usecase.ts";
import { movementView, noteView } from "../../schemas/case-schemas.ts";

const timelineEntry = z.discriminatedUnion("kind", [
	noteView.extend({ kind: z.literal("note") }),
	movementView.extend({ kind: z.literal("movement") }),
]);

export function getCaseTimelineController(
	useCase: GetCaseTimelineUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/:id/timeline",
			{
				schema: {
					operationId: "getCaseTimeline",
					summary:
						"Anotações e andamentos de um caso, do mais novo ao mais antigo",
					params: idParams,
					querystring: pageQuery,
					response: { 200: pageOf(timelineEntry), ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.query),
		);
	};
}
