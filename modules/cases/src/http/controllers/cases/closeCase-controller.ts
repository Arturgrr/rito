import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CloseCaseUseCase } from "../../../usecases/cases/closeCase-usecase.ts";
import { caseDetail } from "../../schemas/case-schemas.ts";

export function closeCaseController(
	useCase: CloseCaseUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/close",
			{
				schema: {
					operationId: "closeCase",
					summary: "Encerra um caso. Os processos continuam monitorados",
					params: idParams,
					response: { 200: caseDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
