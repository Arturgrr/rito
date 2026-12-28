import type { DeadlinesApi, deadlineChanged } from "@rito/contracts";
import { daysBetween, type RequestContext, today } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { OldArrivalRepository } from "../../repositories/old-arrival-repository.ts";
import { refreshReading } from "../reminders/reading-reminders.ts";
import {
	findPendingDeadline,
	isNoticeToRead,
	refreshDeadlineAlerts,
} from "./deadline-alerts.ts";
import { deadlineToReview } from "./deadline-texts.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class RefreshDeadlineChangedUseCase {
	readonly handler = "refresh-deadline-changed";
	readonly #deps: AlertDeps & { deadlines: DeadlinesApi };

	constructor(deps: AlertDeps & { deadlines: DeadlinesApi }) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof deadlineChanged>,
	): Promise<void> {
		const { deadlines, now } = this.#deps;
		const { deadlineId: id, dueOn, previousDueOn } = event.payload;
		const until = daysBetween(previousDueOn, dueOn) > 0 ? dueOn : previousDueOn;
		const current = await findPendingDeadline(deadlines, ctx, id, until);
		const toRead = current && isNoticeToRead(current, event.payload);
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			// Os lembretes de 5, 2, 1 dias saem da rotina, já com a data nova.
			alert:
				current?.status === "proposed" && !toRead
					? deadlineToReview(current, today(now()))
					: null,
			settle: async (tx) => {
				if (current && !toRead) {
					await refreshDeadlineAlerts(tx, current, today(now()));
				} else {
					await new NotificationRepository(tx).settleAbout({
						type: "deadline",
						id,
					});
				}
				if (!current) await new OldArrivalRepository(tx).remove("deadline", id);
				await refreshReading(tx, id, current);
			},
			isCovered: (tx) => new OldArrivalRepository(tx).has("deadline", id),
		});
	}
}
