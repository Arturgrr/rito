import type { ModuleDb } from "@rito/db";
import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import { MovementRepository } from "../../repositories/movement-repository.ts";
import { NoteRepository } from "../../repositories/note-repository.ts";
import { toMovement } from "../movements/movement-views.ts";
import { toNote } from "../notes/note-views.ts";
import { requireCase } from "./case-rules.ts";

type TimelineEntry =
	| ({ kind: "note" } & ReturnType<typeof toNote>)
	| ({ kind: "movement" } & ReturnType<typeof toMovement>);

/** Anotações e andamentos juntos, do mais novo para o mais antigo. */
export class GetCaseTimelineUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		caseId: string,
		page: { page: number; pageSize: number },
	) {
		assertNotAgent(ctx, "case.read_timeline");
		return this.#db.run(ctx, async ({ tx }) => {
			const cases = new CaseRepository(tx, ctx);
			await requireCase(cases, caseId);
			const ids = await cases.listTimelineIds(caseId, page);
			const entries = new Map<string, TimelineEntry>();
			if (ids.length > 0) {
				for (const row of await new NoteRepository(tx).findByIds(ids)) {
					entries.set(row.id, { kind: "note", ...toNote(ctx, row) });
				}
				for (const row of await new MovementRepository(tx).findByIds(ids)) {
					entries.set(row.id, { kind: "movement", ...toMovement(ctx, row) });
				}
			}
			return {
				items: ids.flatMap((id) => entries.get(id) ?? []),
				total: await cases.countTimeline(caseId),
				...page,
			};
		});
	}
}
