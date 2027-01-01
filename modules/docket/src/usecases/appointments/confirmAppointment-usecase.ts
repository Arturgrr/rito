import { assertHuman, type RequestContext } from "@rito/module-kit";
import type { AppointmentDeps } from "./appointment-detail.ts";
import { announceScheduled } from "./appointment-events.ts";
import { changeAppointment } from "./change-appointment.ts";

export class ConfirmAppointmentUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "appointment.confirm");
		return changeAppointment(
			this.#deps,
			ctx,
			id,
			["proposed"],
			async ({ save, publish }) => {
				const row = await save({ status: "scheduled" });
				await announceScheduled({ publish }, row);
				return { action: "confirmed", did: "proposta confirmada", row };
			},
		);
	}
}
