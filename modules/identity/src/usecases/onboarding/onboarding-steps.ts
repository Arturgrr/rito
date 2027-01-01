import { z } from "zod";
import { onboardingSteps } from "../../repositories/onboarding-repository.ts";

export const onboardingStep = z.enum(onboardingSteps);
