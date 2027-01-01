import type { movementsAdded } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { paths } from "../links.ts";
import { dateText, formatCnj } from "../text.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class AlertMovementsAddedUseCase {
	readonly handler = "alert-movements-added";
	readonly #deps: AlertDeps;

	constructor(deps: AlertDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof movementsAdded>,
	): Promise<void> {
		const { proceedingId, caseId, cnjNumber, source, latestTitle, latestOn } =
			event.payload;
		// Quem digitou o andamento já sabe dele.
		if (source === "manual") return;
		const subject = { type: "proceeding", id: proceedingId } as const;
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			alert: {
				category: "movement",
				dedupeKey: `movement:${proceedingId}:${event.id}`,
				title: `Andamento novo no processo ${formatCnj(cnjNumber)}`,
				body: `Mais recente, de ${dateText(latestOn)}: ${latestTitle.slice(0, 200)}`,
				outsideText: "Há andamento novo em um processo.",
				path: paths.case(caseId),
				subject,
			},
			// Um aviso por processo: o novo toma o lugar do que ainda não foi lido.
			settle: (tx) => new NotificationRepository(tx).settleAbout(subject),
		});
	}
}
