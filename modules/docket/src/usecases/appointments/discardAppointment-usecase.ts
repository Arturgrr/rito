import { assertHuman, type RequestContext } from "@rito/module-kit";
import type { AppointmentDeps } from "./appointment-detail.ts";
import { changeAppointment } from "./change-appointment.ts";

export class DiscardAppointmentUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, reason: string | null) {
		assertHuman(ctx, "appointment.discard");
		return changeAppointment(
			this.#deps,
			ctx,
			id,
			["proposed"],
			async ({ save }) => {
				const row = await save({ status: "cancelled" });
				return { action: "discarded", did: "proposta descartada", row, reason };
			},
		);
	}
}
