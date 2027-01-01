import type { ModuleDb } from "@rito/db";
import { CompleteOnboardingStepUseCase } from "./completeOnboardingStep-usecase.ts";
import { GetOnboardingUseCase } from "./getOnboarding-usecase.ts";

/** O guia de primeiros passos de cada pessoa. */
export function createOnboardingUseCases(deps: { db: ModuleDb }) {
	return {
		completeOnboardingStep: new CompleteOnboardingStepUseCase(deps),
		getOnboarding: new GetOnboardingUseCase(deps),
	};
}

export type OnboardingUseCases = ReturnType<typeof createOnboardingUseCases>;
