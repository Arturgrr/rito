import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CalculateDeadlineUseCase } from "../../../usecases/deadlines/calculateDeadline-usecase.ts";
import { calculationInput } from "../../../usecases/deadlines/deadline-calculation.ts";
import { computation } from "../../schemas/deadline-schemas.ts";

export function calculateDeadlineController(
	useCase: CalculateDeadlineUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/calculate",
			{
				schema: {
					operationId: "calculateDeadline",
					summary: "Calcula um prazo sem gravar",
					body: calculationInput,
					response: { 200: computation, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.body),
		);
	};
}
