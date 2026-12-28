import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CreateClientUseCase } from "../../../usecases/clients/createClient-usecase.ts";
import { clientDetail, clientFields } from "../../schemas/client-schemas.ts";

export function createClientController(
	useCase: CreateClientUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/",
			{
				schema: {
					operationId: "createClient",
					summary: "Cadastra um cliente",
					body: clientFields,
					response: { 201: clientDetail, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
