import { assertHuman, type RequestContext } from "@rito/module-kit";
import type { AppointmentDetails } from "./add-appointment.ts";
import type { AppointmentDeps } from "./appointment-detail.ts";
import { announceScheduled } from "./appointment-events.ts";
import { changeAppointment } from "./change-appointment.ts";

/** Altera os dados, menos o horário. */
export class UpdateAppointmentUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: Partial<AppointmentDetails>,
	) {
		assertHuman(ctx, "appointment.edit");
		if (data.caseId) await this.#deps.cases.require(ctx, data.caseId);
		return changeAppointment(
			this.#deps,
			ctx,
			id,
			["proposed", "scheduled", "done"],
			async ({ before, save, publish }) => {
				const row = await save(data);
				// O aviso leva título e caso; quem agenda lembrete precisa dos novos.
				if (
					row.status === "scheduled" &&
					(row.title !== before.title || row.caseId !== before.caseId)
				) {
					await announceScheduled({ publish }, row);
				}
				return { action: "edited", did: "dados alterados", row };
			},
		);
	}
}
