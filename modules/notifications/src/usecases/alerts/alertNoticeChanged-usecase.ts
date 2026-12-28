import type { noticeChanged } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { paths } from "../links.ts";
import { formatCnj } from "../text.ts";
import { instantState } from "./closures.ts";
import { NOTICE_CHANGES } from "./notice-texts.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

/** O aviso da publicação original continua: quem ainda não a leu precisa ver as duas coisas. */
export class AlertNoticeChangedUseCase {
	readonly handler = "alert-notice-changed";
	readonly #deps: AlertDeps;

	constructor(deps: AlertDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof noticeChanged>,
	): Promise<void> {
		const { noticeId, courtCode, change, cnjNumber } = event.payload;
		const title = `O tribunal ${NOTICE_CHANGES[change]} (${courtCode})`;
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			alert: {
				category: "notice",
				dedupeKey: `notice:${noticeId}:${change}:${event.id}`,
				title,
				body: [
					cnjNumber && `Processo ${formatCnj(cnjNumber)}`,
					"Confira se o prazo precisa mudar",
				]
					.filter(Boolean)
					.join("\n"),
				outsideText: `${title}. Confira se o prazo precisa mudar.`,
				path: paths.notice(noticeId),
				subject: {
					type: "notice",
					id: noticeId,
					state: instantState(event.occurredAt),
				},
			},
		});
	}
}
