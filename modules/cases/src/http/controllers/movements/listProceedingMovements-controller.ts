import {
	ctxOf,
	errorResponses,
	idParams,
	pageOf,
	pageQuery,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { ListProceedingMovementsUseCase } from "../../../usecases/movements/listProceedingMovements-usecase.ts";
import { movementView } from "../../schemas/case-schemas.ts";

export function listProceedingMovementsController(
	useCase: ListProceedingMovementsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/proceedings/:id/movements",
			{
				schema: {
					operationId: "listProceedingMovements",
					summary: "Andamentos de um processo, do mais novo ao mais antigo",
					params: idParams,
					querystring: pageQuery,
					response: { 200: pageOf(movementView), ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.query),
		);
	};
}
