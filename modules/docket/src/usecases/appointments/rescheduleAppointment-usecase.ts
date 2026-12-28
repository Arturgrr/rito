import { assertHuman, type RequestContext } from "@rito/module-kit";
import type { AppointmentDeps } from "./appointment-detail.ts";
import { announceScheduled } from "./appointment-events.ts";
import { resolveWhen, type When } from "./appointment-period.ts";
import { describeStart } from "./appointment-texts.ts";
import { changeAppointment } from "./change-appointment.ts";

export class RescheduleAppointmentUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: { when: When; reason: string | null },
	) {
		assertHuman(ctx, "appointment.reschedule");
		const period = resolveWhen(data.when);
		const { allDay } = data.when;
		return changeAppointment(
			this.#deps,
			ctx,
			id,
			["proposed", "scheduled"],
			async ({ before, save, publish }) => {
				if (
					before.allDay === allDay &&
					before.startsAt.getTime() === period.startsAt.getTime() &&
					before.endsAt.getTime() === period.endsAt.getTime()
				) {
					return undefined;
				}
				const row = await save({ ...period, allDay });
				if (row.status === "scheduled") {
					await announceScheduled({ publish }, row);
				}
				return {
					action: "rescheduled",
					did: `horário mudou para ${describeStart(row)}`,
					row,
					reason: data.reason,
				};
			},
		);
	}
}
