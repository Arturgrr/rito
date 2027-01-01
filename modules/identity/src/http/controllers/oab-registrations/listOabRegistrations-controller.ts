import { oabRegistration } from "@rito/contracts";
import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListOabRegistrationsUseCase } from "../../../usecases/oab-registrations/listOabRegistrations-usecase.ts";

export function listOabRegistrationsController(
	useCase: ListOabRegistrationsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/oab-registrations",
			{
				schema: {
					operationId: "listOabRegistrations",
					summary: "OABs monitoradas no DJEN",
					response: { 200: z.array(oabRegistration), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request)),
		);
	};
}
