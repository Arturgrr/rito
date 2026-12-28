import type { appointmentCancelled } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { paths } from "../links.ts";
import { whenText } from "../text.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class AlertAppointmentCancelledUseCase {
	readonly handler = "alert-appointment-cancelled";
	readonly #deps: AlertDeps;

	constructor(deps: AlertDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof appointmentCancelled>,
	): Promise<void> {
		const { appointmentId: id, title } = event.payload;
		const startsAt = new Date(event.payload.startsAt);
		const text = `Compromisso de ${whenText(startsAt)} foi cancelado`;
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			alert:
				startsAt > this.#deps.now()
					? {
							category: "appointment",
							dedupeKey: `appointment:${id}:${startsAt.toISOString()}:cancelled`,
							title: text,
							body: title,
							outsideText: `${text}.`,
							path: paths.appointment(id),
							subject: {
								type: "appointment",
								id,
								state: startsAt.toISOString(),
							},
							expiresAt: startsAt,
						}
					: null,
			settle: (tx) =>
				new NotificationRepository(tx).settleAbout({ type: "appointment", id }),
		});
	}
}
