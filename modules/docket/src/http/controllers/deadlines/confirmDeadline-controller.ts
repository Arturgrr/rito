import {
	ctxOf,
	errorResponses,
	idParams,
	plausibleDate,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ConfirmDeadlineUseCase } from "../../../usecases/deadlines/confirmDeadline-usecase.ts";
import { deadlineView, version } from "../../schemas/deadline-schemas.ts";

export function confirmDeadlineController(
	useCase: ConfirmDeadlineUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/confirm",
			{
				schema: {
					operationId: "confirmDeadline",
					summary: "Confirma a data de um prazo proposto",
					params: idParams,
					body: z.object({
						version,
						dueOn: plausibleDate.describe(
							"A data que a pessoa conferiu. Pode ser outra.",
						),
					}),
					response: { 200: deadlineView, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
