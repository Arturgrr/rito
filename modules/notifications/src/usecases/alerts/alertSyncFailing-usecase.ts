import type { CourtsApi, syncFailing } from "@rito/contracts";
import type { Logger, RequestContext } from "@rito/module-kit";
import { paths } from "../links.ts";
import { whenText } from "../text.ts";
import { SOURCE_NAMES, syncProblemText } from "./court-sync-texts.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class AlertSyncFailingUseCase {
	readonly handler = "alert-sync-failing";
	readonly #deps: AlertDeps & { courts: CourtsApi; logger: Logger };

	constructor(deps: AlertDeps & { courts: CourtsApi; logger: Logger }) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof syncFailing>,
	): Promise<void> {
		const { source, since } = event.payload;
		const current = await this.#currentSync(ctx, source);
		const text =
			(current && syncProblemText(current)) ??
			`Não consegui consultar o ${SOURCE_NAMES[source]} desde ${whenText(new Date(since))}. Pode haver novidade que o Rito ainda não viu: confira no site.`;
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			alert:
				current?.status === "ok"
					? null
					: {
							category: "court_sync",
							dedupeKey: `sync:${source}:failing:${event.id}`,
							title: `Falha ao consultar o ${SOURCE_NAMES[source]}`,
							body: text,
							outsideText: text,
							path: paths.courtSync,
							subject: { type: "court_source", id: source },
						},
		});
	}

	/** `null` se não deu para saber: na dúvida, o aviso de falha sai. */
	async #currentSync(ctx: RequestContext, source: string) {
		const { courts, logger } = this.#deps;
		try {
			const statuses = await courts.syncStatus(ctx);
			return statuses.find((item) => item.source === source) ?? null;
		} catch (error) {
			logger.warn({ err: error }, "could not read court sync status");
			return null;
		}
	}
}
