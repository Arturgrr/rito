import { brazilianState, oabRegistration } from "@rito/contracts";
import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AddOabRegistrationUseCase } from "../../../usecases/oab-registrations/addOabRegistration-usecase.ts";

const oabInput = z.object({
	lawyerName: z.string().trim().min(3).max(200),
	number: z
		.string()
		.trim()
		.toUpperCase()
		.transform((value) => value.replace(/[.\s-]/g, "").replace(/^0+/, ""))
		.pipe(oabRegistration.shape.number),
	state: brazilianState,
});

export function addOabRegistrationController(
	useCase: AddOabRegistrationUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/oab-registrations",
			{
				schema: {
					operationId: "addOabRegistration",
					summary: "Passa a monitorar uma OAB",
					body: oabInput,
					response: { 201: oabRegistration, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
