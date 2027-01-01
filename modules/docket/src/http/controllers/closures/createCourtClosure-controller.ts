import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CreateCourtClosureUseCase } from "../../../usecases/closures/createCourtClosure-usecase.ts";
import { closureView, newClosure } from "../../schemas/closure-schemas.ts";

export function createCourtClosureController(
	useCase: CreateCourtClosureUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/closures",
			{
				schema: {
					operationId: "createCourtClosure",
					summary: "Cadastra um feriado ou suspensão de prazos",
					body: newClosure,
					response: { 201: closureView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
