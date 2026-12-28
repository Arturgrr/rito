import type { RequestContext } from "@rito/module-kit";
import type { NoteRecord } from "../../repositories/note-repository.ts";
import { textFor } from "../text.ts";

export function toNote(ctx: RequestContext, row: NoteRecord) {
	return {
		id: row.id,
		occurredAt: row.createdAt.toISOString(),
		body: textFor(ctx).show(row.body),
		writtenByAi: row.authorKind === "agent",
		authorUserId: row.authorUserId,
	};
}
