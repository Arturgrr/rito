import { defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { AddCaseNoteUseCase } from "../../usecases/notes/addCaseNote-usecase.ts";

export const addCaseNoteTool = (useCase: AddCaseNoteUseCase) =>
	defineAgentTool({
		name: "add_case_note",
		title: "Anotar no caso",
		description:
			"Acrescenta uma anotação ao caso, marcada como escrita por IA, para a pessoa ler no Rito. Use só quando pedirem para " +
			"registrar algo. A anotação não pode ser alterada nem apagada depois, e não cria prazo, compromisso nem documento.",
		effect: "draft",
		input: z.object({
			caseId: z.uuid(),
			body: z.string().trim().min(1).max(5000),
		}),
		async run(ctx, { caseId, body }) {
			const note = await useCase.execute(ctx, caseId, body);
			return { noteId: note.id, writtenByAi: note.writtenByAi };
		},
	});
