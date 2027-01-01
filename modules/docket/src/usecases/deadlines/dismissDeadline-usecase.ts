import { assertHuman, type RequestContext } from "@rito/module-kit";
import { PENDING } from "../../repositories/deadline-repository.ts";
import { type ChangeDeadlineDeps, changeDeadline } from "./change-deadline.ts";
import { publishChange } from "./deadline-changes.ts";
import type { DeadlineView } from "./deadline-views.ts";
import { formatDate } from "./text.ts";

export class DismissDeadlineUseCase {
	readonly #deps: ChangeDeadlineDeps;

	constructor(deps: ChangeDeadlineDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: { version: number; reason: string },
	): Promise<DeadlineView> {
		assertHuman(ctx, "deadline.dismiss");
		const { userId } = ctx.actor;
		return changeDeadline(this.#deps, ctx, id, {
			version: data.version,
			from: PENDING,
			action: "dismissed",
			reason: data.reason,
			set: () => ({
				status: "dismissed",
				closedAt: new Date(),
				closedByUserId: userId,
				closingNote: data.reason,
			}),
			summary: (row) => `Prazo de ${formatDate(row.dueOn)} dispensado`,
			after: (row, uow, before) => publishChange(uow, before, row),
		});
	}
}
