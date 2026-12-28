import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { UpdateCaseUseCase } from "../../../usecases/cases/updateCase-usecase.ts";
import { caseDetail, caseFields } from "../../schemas/case-schemas.ts";

export function updateCaseController(
	useCase: UpdateCaseUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.patch(
			"/:id",
			{
				schema: {
					operationId: "updateCase",
					summary: "Altera os dados de um caso",
					params: idParams,
					body: caseFields.partial(),
					response: { 200: caseDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
