import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import {
	OnboardingRepository,
	type OnboardingStep,
} from "../../repositories/onboarding-repository.ts";

export class GetOnboardingUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
	): Promise<{ completedSteps: OnboardingStep[] }> {
		assertHuman(ctx, "onboarding.read");
		const { userId } = ctx.actor;
		const completedSteps = await this.#db.run(ctx, ({ tx }) =>
			new OnboardingRepository(tx).listSteps(userId),
		);
		return { completedSteps };
	}
}
