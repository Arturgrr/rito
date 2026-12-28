import { assertHuman, type RequestContext } from "@rito/module-kit";
import { type AppointmentDetails, addAppointment } from "./add-appointment.ts";
import type { AppointmentDeps } from "./appointment-detail.ts";
import type { When } from "./appointment-period.ts";

export class CreateAppointmentUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		data: AppointmentDetails & { when: When },
	) {
		assertHuman(ctx, "appointment.schedule");
		return addAppointment(this.#deps, ctx, data, "scheduled");
	}
}
