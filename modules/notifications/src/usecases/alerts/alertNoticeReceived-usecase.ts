import type { noticeReceived } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { paths } from "../links.ts";
import { dateText } from "../text.ts";
import { instantState, wasClosed } from "./closures.ts";
import { noticeBody } from "./notice-texts.ts";
import { addOldNotice, arrivedOld } from "./old-arrivals.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
	requireMembers,
} from "./react-to-event.ts";

export class AlertNoticeReceivedUseCase {
	readonly handler = "alert-notice-received";
	readonly #deps: AlertDeps;

	constructor(deps: AlertDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof noticeReceived>,
	): Promise<void> {
		const { noticeId, courtCode, availableOn, publishedOn } = event.payload;
		if (arrivedOld(availableOn, event.occurredAt)) {
			return this.#groupOldNotice(ctx, event);
		}
		const again = event.payload.republicationOf ? " (republicação)" : "";
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			alert: {
				category: "notice",
				dedupeKey: `notice:${noticeId}`,
				title: `Nova publicação do ${courtCode}${again}`,
				body: noticeBody(event.payload),
				outsideText: `Nova publicação do ${courtCode}${again}, com data de ${dateText(publishedOn)}.`,
				path: paths.notice(noticeId),
				subject: {
					type: "notice",
					id: noticeId,
					state: instantState(event.occurredAt),
				},
			},
		});
	}

	async #groupOldNotice(
		ctx: RequestContext,
		event: EventOf<typeof noticeReceived>,
	): Promise<void> {
		const { db, identity, available, requestDelivery, now } = this.#deps;
		const { occurredAt } = event;
		const { noticeId: id, availableOn } = event.payload;
		const members = await requireMembers(identity, ctx);
		let queued = false;
		await db.runOnce(ctx, event, this.handler, async ({ tx }) => {
			if (await wasClosed(tx, { type: "notice", id }, occurredAt)) return;
			queued = await addOldNotice(
				tx,
				ctx,
				members,
				{ id, availableOn, occurredAt },
				{ available, now: now() },
			);
		});
		if (queued) await requestDelivery.execute(ctx);
	}
}
