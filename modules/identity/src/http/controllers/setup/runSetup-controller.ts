import { errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { RunSetupUseCase } from "../../../usecases/setup/runSetup-usecase.ts";

export function runSetupController(
	useCase: RunSetupUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/setup",
			{
				config: {
					access: "public",
					rateLimit: { max: 5, timeWindow: "1 minute" },
				},
				schema: {
					operationId: "runSetup",
					summary: "Cria o primeiro usuário e o escritório",
					body: z.object({
						setupToken: z.string().max(200).optional(),
						officeName: z.string().trim().min(2).max(200),
						name: z.string().trim().min(2).max(200),
						email: z.email().max(200),
						password: z.string().min(12).max(200),
					}),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(request.body);
				return reply.status(204).send(null);
			},
		);
	};
}
