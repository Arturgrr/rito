import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { MoveProceedingUseCase } from "../../../usecases/proceedings/moveProceeding-usecase.ts";
import { proceedingDetail } from "../../schemas/case-schemas.ts";

export function moveProceedingController(
	useCase: MoveProceedingUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/proceedings/:id/move",
			{
				schema: {
					operationId: "moveProceeding",
					summary:
						"Passa para outro caso um processo cadastrado no caso errado",
					params: idParams,
					body: z.object({ caseId: z.uuid() }),
					response: { 200: proceedingDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body.caseId),
		);
	};
}
