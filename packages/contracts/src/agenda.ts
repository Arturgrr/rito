import { defineEvent, type RequestContext } from "@rito/module-kit";
import { z } from "zod";

export const appointmentKind = z.enum([
	"hearing",
	"meeting",
	"expert_examination",
	"other",
]);
export const appointmentStatus = z.enum([
	"proposed",
	"scheduled",
	"done",
	"cancelled",
]);

export interface AppointmentSummary {
	id: string;
	title: string;
	kind: z.output<typeof appointmentKind>;
	status: z.output<typeof appointmentStatus>;
	/** ISO com fuso. */
	startsAt: string;
	endsAt: string;
	location: string | null;
	caseId: string | null;
}

export interface AgendaApi {
	listBetween(
		ctx: RequestContext,
		range: { from: string; to: string },
	): Promise<AppointmentSummary[]>;
}

const appointmentEvent = z.object({
	appointmentId: z.uuid(),
	caseId: z.uuid().nullable(),
	title: z.string(),
	startsAt: z.iso.datetime({ offset: true }),
});
/** Um agente propôs; ninguém confirmou. O título é texto do agente. */
export const appointmentProposed = defineEvent(
	"agenda.appointment_proposed",
	appointmentEvent,
);
export const appointmentScheduled = defineEvent(
	"agenda.appointment_scheduled",
	appointmentEvent,
);
export const appointmentCancelled = defineEvent(
	"agenda.appointment_cancelled",
	appointmentEvent,
);
