import type { AgendaApi, appointmentProposed } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { paths } from "../links.ts";
import { agentText } from "../text.ts";
import { appointmentText } from "./appointment-texts.ts";
import { appointmentsAround, startOf } from "./current-state.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class AlertAppointmentProposedUseCase {
	readonly handler = "alert-appointment-proposed";
	readonly #deps: AlertDeps & { agenda: AgendaApi };

	constructor(deps: AlertDeps & { agenda: AgendaApi }) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof appointmentProposed>,
	): Promise<void> {
		const { appointmentId: id, title } = event.payload;
		const state = startOf(event.payload);
		// Descartar não gera evento, e confirmar pode ter chegado antes.
		const current = (
			await appointmentsAround(this.#deps.agenda, ctx, [state])
		).find((item) => item.id === id);
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			alert:
				current?.status === "proposed"
					? {
							category: "appointment",
							dedupeKey: `appointment:${id}:${state}:proposed`,
							title: "Um agente propôs um compromisso; confirme ou descarte",
							body: `${appointmentText(current)}\nTítulo escrito pelo agente: ${agentText(title)}`,
							outsideText: "Um agente propôs um compromisso.",
							path: paths.appointment(id),
							subject: { type: "appointment", id, state },
							inAppOnly: true,
						}
					: null,
		});
	}
}
