import type { DeadlinesApi, deadlineProposed } from "@rito/contracts";
import { type RequestContext, today } from "@rito/module-kit";
import { findPendingDeadline, isNoticeToRead } from "./deadline-alerts.ts";
import { deadlineState, deadlineToReview } from "./deadline-texts.ts";
import { addOldDeadline, arrivedOld } from "./old-arrivals.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class AlertDeadlineProposedUseCase {
	readonly handler = "alert-deadline-proposed";
	readonly #deps: AlertDeps & { deadlines: DeadlinesApi };

	constructor(deps: AlertDeps & { deadlines: DeadlinesApi }) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof deadlineProposed>,
	): Promise<void> {
		const { deadlines, now } = this.#deps;
		const { deadlineId: id, dueOn, noticeAvailableOn } = event.payload;
		const current = await findPendingDeadline(deadlines, ctx, id, dueOn);
		// Proposta de pessoa ou agente sobre publicação antiga é novidade; a do Rito chegou junto com ela.
		const old =
			noticeAvailableOn !== null &&
			event.actor.kind === "system" &&
			arrivedOld(noticeAvailableOn, event.occurredAt);
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			alert:
				current?.status === "proposed" &&
				deadlineState(current) === deadlineState(event.payload)
					? deadlineToReview(current, today(now()))
					: null,
			settle: async (tx) => {
				if (!old || current?.status !== "proposed") return;
				await addOldDeadline(tx, ctx, {
					id,
					availableOn: noticeAvailableOn,
					occurredAt: event.occurredAt,
				});
			},
			isCovered: async () =>
				old || (current !== null && isNoticeToRead(current, event.payload)),
		});
	}
}
