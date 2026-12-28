import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import {
	type AppointmentDeps,
	loadAppointmentDetail,
} from "./appointment-detail.ts";

export class GetAppointmentUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string) {
		assertNotAgent(ctx, "appointment.get");
		return loadAppointmentDetail(this.#deps, ctx, id);
	}
}
