import { movement } from "@rito/contracts";
import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AddManualMovementUseCase } from "../../../usecases/movements/addManualMovement-usecase.ts";
import { optionalText } from "../../schemas/text-schemas.ts";

export function addManualMovementController(
	useCase: AddManualMovementUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/proceedings/:id/movements",
			{
				schema: {
					operationId: "addManualMovement",
					summary: "Inclui à mão um andamento visto fora do Rito",
					params: idParams,
					body: z.object({
						occurredAt: movement.shape.occurredAt,
						title: z.string().trim().min(2).max(500),
						detail: optionalText(20_000),
					}),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				const { detail = null, ...data } = request.body;
				await useCase.execute(ctxOf(request), request.params.id, {
					...data,
					detail,
				});
				return reply.status(204).send(null);
			},
		);
	};
}
