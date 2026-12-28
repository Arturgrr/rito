import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { ReopenCaseUseCase } from "../../../usecases/cases/reopenCase-usecase.ts";
import { caseDetail } from "../../schemas/case-schemas.ts";

export function reopenCaseController(
	useCase: ReopenCaseUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/reopen",
			{
				schema: {
					operationId: "reopenCase",
					summary: "Reabre um caso encerrado",
					params: idParams,
					response: { 200: caseDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
