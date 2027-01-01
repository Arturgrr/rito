import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AddClientContactUseCase } from "../../../usecases/clients/addClientContact-usecase.ts";
import { contactFields, contactView } from "../../schemas/client-schemas.ts";

export function addClientContactController(
	useCase: AddClientContactUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/contacts",
			{
				schema: {
					operationId: "addClientContact",
					summary: "Adiciona um contato ao cliente",
					params: idParams,
					body: contactFields,
					response: { 201: contactView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(
						await useCase.execute(
							ctxOf(request),
							request.params.id,
							request.body,
						),
					),
		);
	};
}
