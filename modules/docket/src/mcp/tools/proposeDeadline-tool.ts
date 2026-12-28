import { defineAgentTool, plausibleDate } from "@rito/module-kit";
import { z } from "zod";
import { calculationInput } from "../../usecases/deadlines/deadline-calculation.ts";
import type { ProposeDeadlineUseCase } from "../../usecases/deadlines/proposeDeadline-usecase.ts";
import { briefDeadline } from "../deadline-views.ts";

export const proposeDeadlineTool = (useCase: ProposeDeadlineUseCase) =>
	defineAgentTool({
		name: "propose_deadline",
		title: "Propor prazo",
		description:
			"Cria uma PROPOSTA de prazo em um caso, que só vale depois que uma pessoa confirmar no Rito. Prefira enviar `calculation` para o Rito calcular; use `dueOn` só se a data estiver escrita na decisão. Explique em `justification` de onde o prazo saiu. Não confirma, altera nem cumpre prazo.",
		effect: "draft",
		input: z.object({
			caseId: z.uuid(),
			title: z.string().trim().min(2).max(300),
			justification: z.string().trim().min(5).max(2000),
			calculation: calculationInput.optional(),
			dueOn: plausibleDate.optional(),
		}),
		async run(ctx, { justification, ...input }) {
			return briefDeadline(
				await useCase.execute(ctx, { ...input, notes: justification }),
			);
		},
	});
