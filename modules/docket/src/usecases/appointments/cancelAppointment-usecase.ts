import { appointmentCancelled } from "@rito/contracts";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import type { AppointmentDeps } from "./appointment-detail.ts";
import { appointmentEvent } from "./appointment-events.ts";
import { changeAppointment } from "./change-appointment.ts";

export class CancelAppointmentUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, reason: string | null) {
		assertHuman(ctx, "appointment.cancel");
		return changeAppointment(
			this.#deps,
			ctx,
			id,
			["scheduled"],
			async ({ save, publish }) => {
				const row = await save({ status: "cancelled" });
				await publish(appointmentCancelled, appointmentEvent(row));
				return { action: "cancelled", did: "cancelado", row, reason };
			},
		);
	}
}
