import { appointmentScheduled } from "@rito/contracts";
import type { UnitOfWork } from "@rito/db";
import type { AppointmentRecord } from "../../repositories/appointment-repository.ts";
import { officeIso } from "./office-time.ts";

export function appointmentEvent(row: AppointmentRecord) {
	return {
		appointmentId: row.id,
		caseId: row.caseId,
		title: row.title,
		startsAt: officeIso(row.startsAt),
	};
}

/** Também sai ao remarcar: vale sempre o último aviso de cada `appointmentId`. */
export function announceScheduled(
	{ publish }: Pick<UnitOfWork, "publish">,
	row: AppointmentRecord,
): Promise<void> {
	return publish(appointmentScheduled, appointmentEvent(row));
}
