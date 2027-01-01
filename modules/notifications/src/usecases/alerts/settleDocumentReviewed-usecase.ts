import type { documentReviewed } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { closeSubject } from "./closures.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class SettleDocumentReviewedUseCase {
	readonly handler = "settle-document-reviewed";
	readonly #deps: AlertDeps;

	constructor(deps: AlertDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof documentReviewed>,
	): Promise<void> {
		const { documentId: id } = event.payload;
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			settle: (tx) =>
				closeSubject(tx, ctx, { type: "document", id }, event.occurredAt),
		});
	}
}
