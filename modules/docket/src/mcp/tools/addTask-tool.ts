import { defineAgentTool, plausibleDate } from "@rito/module-kit";
import { z } from "zod";
import type { CreateTaskUseCase } from "../../usecases/tasks/createTask-usecase.ts";

export const addTaskTool = (useCase: CreateTaskUseCase) =>
	defineAgentTool({
		name: "add_task",
		title: "Criar tarefa",
		description:
			"Acrescenta uma tarefa simples para a pessoa fazer, com data opcional, ligada ou não a um caso ou prazo. Fica marcada como criada por agente. Não serve para registrar prazo processual (use propose_deadline), e não conclui, altera nem apaga tarefas.",
		effect: "draft",
		input: z.object({
			title: z.string().trim().min(2).max(300),
			notes: z.string().trim().max(2000).nullable().default(null),
			dueOn: plausibleDate.nullable().default(null),
			caseId: z.uuid().nullable().default(null),
			deadlineId: z.uuid().nullable().default(null),
		}),
		async run(ctx, input) {
			const task = await useCase.execute(ctx, input);
			return {
				id: task.id,
				title: task.title,
				status: task.status,
				dueOn: task.dueOn,
				caseId: task.caseId,
			};
		},
	});
