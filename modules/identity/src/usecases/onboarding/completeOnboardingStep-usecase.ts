import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import {
	OnboardingRepository,
	type OnboardingStep,
} from "../../repositories/onboarding-repository.ts";

export class CompleteOnboardingStepUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, step: OnboardingStep): Promise<void> {
		assertHuman(ctx, "onboarding.complete_step");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, ({ tx }) =>
			new OnboardingRepository(tx).add({
				tenantId: ctx.tenantId,
				userId,
				step,
			}),
		);
	}
}
