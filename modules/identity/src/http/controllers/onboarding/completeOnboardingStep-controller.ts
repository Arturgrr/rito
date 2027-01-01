import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { CompleteOnboardingStepUseCase } from "../../../usecases/onboarding/completeOnboardingStep-usecase.ts";
import { onboardingStep } from "../../../usecases/onboarding/onboarding-steps.ts";

export function completeOnboardingStepController(
	useCase: CompleteOnboardingStepUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.put(
			"/onboarding/steps/:step",
			{
				schema: {
					operationId: "completeOnboardingStep",
					summary: "Marca um dos primeiros passos como feito",
					params: z.object({ step: onboardingStep }),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.params.step);
				return reply.status(204).send(null);
			},
		);
	};
}
