import type { ModuleDb } from "@rito/db";
import { AppError, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { NoteRepository } from "../../repositories/note-repository.ts";
import { caseLabel, requireCase } from "../cases/case-rules.ts";
import { toNote } from "./note-views.ts";

/** Agente também pode anotar; a autoria vem do contexto, nunca de quem chama. */
export class AddCaseNoteUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, caseId: string, body: string) {
		const { actor } = ctx;
		if (actor.kind === "system") {
			throw new AppError("forbidden", "Rotina automática não faz anotação.");
		}
		return this.#db.run(ctx, async ({ tx, audit }) => {
			const parent = await requireCase(new CaseRepository(tx, ctx), caseId);
			const title = caseLabel(parent.row.title);
			const note = await new NoteRepository(tx).create({
				tenantId: ctx.tenantId,
				caseId,
				authorKind: actor.kind,
				authorUserId: actor.userId,
				agentClientId: actor.kind === "agent" ? actor.clientId : null,
				body,
			});
			await audit({
				action: "case_note.created",
				entityType: "case",
				entityId: caseId,
				summary:
					actor.kind === "agent"
						? `Agente de IA anotou no caso ${title}.`
						: `Anotação incluída no caso ${title}.`,
			});
			return toNote(ctx, note);
		});
	}
}
