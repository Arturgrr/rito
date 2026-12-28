import type { noticeHandled } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { closeSubject } from "./closures.ts";
import { removeOldNotice } from "./old-arrivals.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class SettleNoticeHandledUseCase {
	readonly handler = "settle-notice-handled";
	readonly #deps: AlertDeps;

	constructor(deps: AlertDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof noticeHandled>,
	): Promise<void> {
		const { noticeId: id } = event.payload;
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			settle: async (tx) => {
				await closeSubject(tx, ctx, { type: "notice", id }, event.occurredAt);
				await removeOldNotice(tx, ctx, id);
			},
		});
	}
}
