import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CreateCaseUseCase } from "../../../usecases/cases/createCase-usecase.ts";
import { caseDetail, caseFields } from "../../schemas/case-schemas.ts";

export function createCaseController(
	useCase: CreateCaseUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/",
			{
				schema: {
					operationId: "createCase",
					summary: "Abre um caso",
					body: caseFields,
					response: { 201: caseDetail, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
