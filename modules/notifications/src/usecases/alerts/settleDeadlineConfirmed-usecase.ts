import type { DeadlinesApi, deadlineConfirmed } from "@rito/contracts";
import { type RequestContext, today } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { OldArrivalRepository } from "../../repositories/old-arrival-repository.ts";
import { refreshReading } from "../reminders/reading-reminders.ts";
import {
	findPendingDeadline,
	refreshDeadlineAlerts,
} from "./deadline-alerts.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class SettleDeadlineConfirmedUseCase {
	readonly handler = "settle-deadline-confirmed";
	readonly #deps: AlertDeps & { deadlines: DeadlinesApi };

	constructor(deps: AlertDeps & { deadlines: DeadlinesApi }) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof deadlineConfirmed>,
	): Promise<void> {
		const { deadlines, now } = this.#deps;
		const { deadlineId: id, dueOn } = event.payload;
		const current = await findPendingDeadline(deadlines, ctx, id, dueOn);
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			settle: async (tx) => {
				await new NotificationRepository(tx).settleAbout(
					{ type: "deadline", id },
					{ stages: ["proposed"] },
				);
				await new OldArrivalRepository(tx).remove("deadline", id);
				await refreshReading(tx, id, null);
				// Confirmar com outra data também muda o que os avisos dizem.
				if (current) await refreshDeadlineAlerts(tx, current, today(now()));
			},
		});
	}
}
