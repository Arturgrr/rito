import type { ModuleDb } from "@rito/db";
import { AddCaseNoteUseCase } from "./addCaseNote-usecase.ts";
import { ListRecentCaseNotesUseCase } from "./listRecentCaseNotes-usecase.ts";

export function createNoteUseCases(deps: { db: ModuleDb }) {
	return {
		addCaseNote: new AddCaseNoteUseCase(deps),
		listRecentCaseNotes: new ListRecentCaseNotesUseCase(deps),
	};
}

export type NoteUseCases = ReturnType<typeof createNoteUseCases>;
