import type { AgendaApi, appointmentScheduled } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { paths } from "../links.ts";
import { appointmentText } from "./appointment-texts.ts";
import { appointmentsAround, isUpcoming, startOf } from "./current-state.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class AlertAppointmentScheduledUseCase {
	readonly handler = "alert-appointment-scheduled";
	readonly #deps: AlertDeps & { agenda: AgendaApi };

	constructor(deps: AlertDeps & { agenda: AgendaApi }) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof appointmentScheduled>,
	): Promise<void> {
		const { agenda, now } = this.#deps;
		const { appointmentId: id, title } = event.payload;
		const state = startOf(event.payload);
		const current = (await appointmentsAround(agenda, ctx, [state])).find(
			(item) => item.id === id && startOf(item) === state,
		);
		const upcoming = current && isUpcoming(current) ? current : null;
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			alert:
				upcoming && new Date(state) > now()
					? {
							category: "appointment",
							dedupeKey: `appointment:${id}:${state}:scheduled`,
							title: `Na agenda: ${appointmentText(upcoming)}`,
							body: title,
							outsideText: `Na agenda: ${appointmentText(upcoming)}.`,
							path: paths.appointment(id),
							subject: { type: "appointment", id, state },
							needsRecheck: true,
							expiresAt: new Date(state),
						}
					: null,
			// Confirmado, ninguém mais precisa decidir. Remarcado, o horário anterior não vale mais.
			settle: (tx) =>
				new NotificationRepository(tx).settleDecidedAppointment(
					id,
					upcoming ? state : null,
				),
		});
	}
}
