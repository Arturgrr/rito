import type { deadlineCompleted } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { OldArrivalRepository } from "../../repositories/old-arrival-repository.ts";
import { refreshReading } from "../reminders/reading-reminders.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class SettleDeadlineCompletedUseCase {
	readonly handler = "settle-deadline-completed";
	readonly #deps: AlertDeps;

	constructor(deps: AlertDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof deadlineCompleted>,
	): Promise<void> {
		const { deadlineId: id } = event.payload;
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			settle: async (tx) => {
				await new OldArrivalRepository(tx).remove("deadline", id);
				await refreshReading(tx, id, null);
				await new NotificationRepository(tx).settleAbout({
					type: "deadline",
					id,
				});
			},
		});
	}
}
