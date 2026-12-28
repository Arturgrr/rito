import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { UpdateClientContactUseCase } from "../../../usecases/clients/updateClientContact-usecase.ts";
import {
	contactFields,
	contactParams,
	contactView,
} from "../../schemas/client-schemas.ts";

export function updateClientContactController(
	useCase: UpdateClientContactUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.put(
			"/:id/contacts/:contactId",
			{
				schema: {
					operationId: "updateClientContact",
					summary: "Substitui os dados de um contato",
					params: contactParams,
					body: contactFields,
					response: { 200: contactView, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(
					ctxOf(request),
					request.params.id,
					request.params.contactId,
					request.body,
				),
		);
	};
}
