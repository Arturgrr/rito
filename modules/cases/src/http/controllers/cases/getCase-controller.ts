import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { GetCaseUseCase } from "../../../usecases/cases/getCase-usecase.ts";
import { caseDetail } from "../../schemas/case-schemas.ts";

export function getCaseController(
	useCase: GetCaseUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/:id",
			{
				schema: {
					operationId: "getCase",
					summary: "Detalhe de um caso, com os processos",
					params: idParams,
					response: { 200: caseDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
