import type { CivilDate, RequestContext } from "@rito/module-kit";
import { type AppointmentDetails, addAppointment } from "./add-appointment.ts";
import type { AppointmentDeps } from "./appointment-detail.ts";
import type { When } from "./appointment-period.ts";
import { officeInstant, officeIso } from "./office-time.ts";

export type AppointmentProposal = AppointmentDetails & {
	date: CivilDate;
	/** `HH:MM` no relógio de São Paulo. Sem hora, vale o dia inteiro. */
	startTime: string | null;
	durationMinutes: number;
};

/** Único caminho do agente de IA: nada vai para a agenda sem uma pessoa confirmar. */
export class ProposeAppointmentUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, proposal: AppointmentProposal) {
		const { date, startTime, durationMinutes, ...details } = proposal;
		return addAppointment(
			this.#deps,
			ctx,
			{ ...details, when: whenOf(date, startTime, durationMinutes) },
			"proposed",
		);
	}
}

function whenOf(
	date: CivilDate,
	startTime: string | null,
	minutes: number,
): When {
	if (!startTime) return { allDay: true, startsOn: date, endsOn: date };
	const start = officeInstant(date, startTime);
	return {
		allDay: false,
		startsAt: officeIso(start),
		endsAt: officeIso(new Date(start.getTime() + minutes * 60_000)),
	};
}
