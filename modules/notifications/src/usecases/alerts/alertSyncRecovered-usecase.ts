import type { syncRecovered } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { paths } from "../links.ts";
import { SOURCE_NAMES } from "./court-sync-texts.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class AlertSyncRecoveredUseCase {
	readonly handler = "alert-sync-recovered";
	readonly #deps: AlertDeps;

	constructor(deps: AlertDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof syncRecovered>,
	): Promise<void> {
		const { source } = event.payload;
		const text = `A consulta ao ${SOURCE_NAMES[source]} voltou a funcionar`;
		const subject = { type: "court_source", id: source } as const;
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			alert: {
				category: "court_sync",
				dedupeKey: `sync:${source}:recovered:${event.id}`,
				title: text,
				body: null,
				outsideText: `${text}.`,
				path: paths.courtSync,
				subject,
			},
			settle: (tx) => new NotificationRepository(tx).settleAbout(subject),
		});
	}
}
