import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { NoteRepository } from "../../repositories/note-repository.ts";
import { requireCase } from "../cases/case-rules.ts";
import { toNote } from "./note-views.ts";

export class ListRecentCaseNotesUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, caseId: string, limit: number) {
		return this.#db.run(ctx, async ({ tx }) => {
			await requireCase(new CaseRepository(tx, ctx), caseId);
			const rows = await new NoteRepository(tx).listRecent(caseId, limit);
			return rows.map((row) => toNote(ctx, row));
		});
	}
}
