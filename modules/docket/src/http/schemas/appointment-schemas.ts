import { appointmentKind, appointmentStatus } from "@rito/contracts";
import { civilDate } from "@rito/module-kit";
import { z } from "zod";

const instant = z.iso.datetime({ offset: true });

export const when = z.discriminatedUnion("allDay", [
	z.object({
		allDay: z.literal(false),
		startsAt: instant,
		endsAt: instant,
	}),
	z.object({
		allDay: z.literal(true),
		startsOn: civilDate,
		endsOn: civilDate.describe("Último dia, incluído"),
	}),
]);

export const reasonBody = z.object({
	reason: z.string().trim().min(1).max(500).nullable().default(null),
});

export const appointment = z.object({
	id: z.uuid(),
	title: z.string(),
	kind: appointmentKind,
	status: appointmentStatus,
	allDay: z.boolean(),
	startsAt: instant,
	endsAt: instant.describe("Fim exclusivo"),
	startsOn: civilDate,
	endsOn: civilDate.describe("Último dia ocupado, incluído"),
	location: z.string().nullable(),
	videoUrl: z.string().nullable(),
	caseId: z.uuid().nullable(),
	caseTitle: z.string().nullable(),
	notes: z.string().nullable(),
	proposedByAgent: z.boolean(),
	createdAt: instant,
});

export const appointmentDetail = appointment.extend({
	/** Outros compromissos no mesmo horário. É aviso, não impede. */
	conflicts: z.array(
		appointment.pick({
			id: true,
			title: true,
			kind: true,
			status: true,
			startsAt: true,
			endsAt: true,
			allDay: true,
		}),
	),
	history: z.array(
		z.object({
			action: z.enum([
				"confirmed",
				"discarded",
				"rescheduled",
				"edited",
				"cancelled",
				"done",
			]),
			at: instant,
			userId: z.uuid(),
			reason: z.string().nullable(),
			previousStartsAt: instant.nullable(),
			previousEndsAt: instant.nullable(),
		}),
	),
});
