import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type {
	DeadlineDetail,
	GetDeadlineUseCase,
} from "../../../usecases/deadlines/getDeadline-usecase.ts";
import { deadlineDetail } from "../../schemas/deadline-schemas.ts";

export function getDeadlineController(
	useCase: GetDeadlineUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/:id",
			{
				schema: {
					operationId: "getDeadline",
					summary: "Um prazo, com a conta e o histórico",
					params: idParams,
					response: { 200: deadlineDetail, ...errorResponses },
				},
			},
			async (request) => {
				const found = await useCase.execute(ctxOf(request), request.params.id);
				return { ...found, calculation: toCalculationView(found.calculation) };
			},
		);
	};
}

function toCalculationView(calculation: DeadlineDetail["calculation"]) {
	if (!calculation) return null;
	const { input, result } = calculation;
	return {
		input: {
			...input,
			availableOn: input.availableOn ?? null,
			publishedOn: input.publishedOn ?? null,
			recess: input.recess ?? null,
			locality: input.locality ?? null,
		},
		result,
	};
}
