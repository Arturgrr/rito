import type { JobDefinition } from "@rito/module-kit";
import type { ExtendMonthlyAgreementsUseCase } from "../usecases/agreements/extendMonthlyAgreements-usecase.ts";

export const extendMonthlyAgreementsJob = (
	useCase: ExtendMonthlyAgreementsUseCase,
) =>
	({
		name: "extend-monthly-agreements",
		cron: "20 3 * * *",
		run: (ctx) => useCase.execute(ctx),
	}) satisfies JobDefinition;
