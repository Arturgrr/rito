import { defineAgentTool } from "@rito/module-kit";
import type { CalculateDeadlineUseCase } from "../../usecases/deadlines/calculateDeadline-usecase.ts";
import { calculationInput } from "../../usecases/deadlines/deadline-calculation.ts";
import { briefComputation } from "../deadline-views.ts";

export const calculateDeadlineTool = (useCase: CalculateDeadlineUseCase) =>
	defineAgentTool({
		name: "calculate_deadline",
		title: "Calcular prazo",
		description:
			"Calcula um vencimento sem gravar. Informe o tribunal, a disponibilização no DJEN (`availableOn`) OU a publicação (`publishedOn`), os dias e se são úteis ou corridos. Sempre repita os avisos para a pessoa. É uma estimativa para conferência, não a confirmação de um prazo.",
		effect: "read",
		input: calculationInput,
		async run(ctx, input) {
			const result = await useCase.execute(ctx, input);
			return {
				...briefComputation(result),
				alternative: result.alternative,
				warnings: result.warnings,
			};
		},
	});
