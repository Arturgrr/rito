import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GetOnboardingUseCase } from "../../../usecases/onboarding/getOnboarding-usecase.ts";
import { onboardingStep } from "../../../usecases/onboarding/onboarding-steps.ts";

export function getOnboardingController(
	useCase: GetOnboardingUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/onboarding",
			{
				schema: {
					operationId: "getOnboarding",
					summary: "Primeiros passos que a pessoa já marcou",
					response: {
						200: z.object({ completedSteps: z.array(onboardingStep) }),
						...errorResponses,
					},
				},
			},
			(request) => useCase.execute(ctxOf(request)),
		);
	};
}
