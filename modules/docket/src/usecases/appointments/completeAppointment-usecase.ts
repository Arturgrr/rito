import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import type { AppointmentDeps } from "./appointment-detail.ts";
import { changeAppointment } from "./change-appointment.ts";

export class CompleteAppointmentUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "appointment.complete");
		return changeAppointment(
			this.#deps,
			ctx,
			id,
			["scheduled"],
			async ({ before, save }) => {
				// Dar por feito antes da hora tiraria da vista uma audiência que ainda vai acontecer.
				if (before.startsAt > new Date()) {
					throw new AppError(
						"unprocessable",
						"Este compromisso ainda não começou. Remarque ou cancele, se for o caso.",
					);
				}
				const row = await save({ status: "done" });
				return { action: "done", did: "marcado como realizado", row };
			},
		);
	}
}
