import { deadlineCompleted } from "@rito/contracts";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { type ChangeDeadlineDeps, changeDeadline } from "./change-deadline.ts";
import { eventOf } from "./deadline-changes.ts";
import type { DeadlineView } from "./deadline-views.ts";
import { formatDate } from "./text.ts";

export class CompleteDeadlineUseCase {
	readonly #deps: ChangeDeadlineDeps;

	constructor(deps: ChangeDeadlineDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: { version: number; note?: string | undefined },
	): Promise<DeadlineView> {
		assertHuman(ctx, "deadline.complete");
		const { userId } = ctx.actor;
		return changeDeadline(this.#deps, ctx, id, {
			version: data.version,
			from: ["open"],
			action: "completed",
			reason: data.note ?? null,
			set: () => ({
				status: "done",
				closedAt: new Date(),
				closedByUserId: userId,
				closingNote: data.note ?? null,
			}),
			summary: (row) =>
				`Prazo de ${formatDate(row.dueOn)} marcado como cumprido`,
			after: (row, { publish }) => publish(deadlineCompleted, eventOf(row)),
		});
	}
}
