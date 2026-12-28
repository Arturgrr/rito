import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CreateDeadlineUseCase } from "../../../usecases/deadlines/createDeadline-usecase.ts";
import { deadlineView, newDeadline } from "../../schemas/deadline-schemas.ts";

export function createDeadlineController(
	useCase: CreateDeadlineUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/",
			{
				schema: {
					operationId: "createDeadline",
					summary: "Cria um prazo já confirmado",
					body: newDeadline,
					response: { 201: deadlineView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
