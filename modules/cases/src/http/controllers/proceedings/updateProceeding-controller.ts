import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { UpdateProceedingUseCase } from "../../../usecases/proceedings/updateProceeding-usecase.ts";
import {
	proceedingDetail,
	proceedingFields,
} from "../../schemas/case-schemas.ts";

export function updateProceedingController(
	useCase: UpdateProceedingUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.patch(
			"/proceedings/:id",
			{
				schema: {
					operationId: "updateProceeding",
					summary:
						"Altera um processo, o segredo de justiça ou o monitoramento",
					params: idParams,
					body: proceedingFields.extend({ monitored: z.boolean().optional() }),
					response: { 200: proceedingDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
