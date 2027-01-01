import type { AppointmentSummary } from "@rito/contracts";
import { paths } from "../links.ts";
import { timeText, whenText } from "../text.ts";
import type { Alert } from "./raise-alerts.ts";

const APPOINTMENT_NAMES: Record<AppointmentSummary["kind"], string> = {
	hearing: "Audiência",
	meeting: "Reunião",
	expert_examination: "Perícia",
	other: "Compromisso",
};

const DAY = 86_400_000;

/** Dia inteiro chega da agenda como meia-noite a meia-noite; mostrar "00:00" confundiria. */
export function isAllDay(startsAt: Date, endsAt: Date): boolean {
	return (
		timeText(startsAt) === "00:00" &&
		endsAt.getTime() - startsAt.getTime() >= DAY - 60_000
	);
}

export const appointmentText = (
	item: Pick<AppointmentSummary, "kind" | "status" | "startsAt" | "endsAt">,
) => {
	const startsAt = new Date(item.startsAt);
	const allDay = isAllDay(startsAt, new Date(item.endsAt));
	return `${APPOINTMENT_NAMES[item.kind]} em ${whenText(startsAt, allDay)}${item.status === "proposed" ? ", ainda não confirmada na agenda" : ""}`;
};

export type AppointmentStage = "day" | "soon";

/** Dia inteiro começa à meia-noite; 15 horas antes são 9h da véspera. */
const ALL_DAY_HOURS = 15;

export function appointmentStage(
	item: Pick<AppointmentSummary, "startsAt" | "endsAt">,
	now: Date,
): AppointmentStage | null {
	const startsAt = new Date(item.startsAt);
	const allDay = isAllDay(startsAt, new Date(item.endsAt));
	const hours = (startsAt.getTime() - now.getTime()) / 3_600_000;
	if (hours <= 0 || hours > (allDay ? ALL_DAY_HOURS : 24)) return null;
	return hours <= 2 && !allDay ? "soon" : "day";
}

export function appointmentReminder(
	item: AppointmentSummary,
	stage: AppointmentStage,
): Alert {
	const startsAt = new Date(item.startsAt);
	const text = appointmentText(item);
	return {
		category: "appointment",
		dedupeKey: `appointment:${item.id}:${startsAt.toISOString()}:${stage}`,
		title: text,
		body: [item.title, item.location].filter(Boolean).join("\n"),
		outsideText: `${text}.`,
		path: paths.appointment(item.id),
		subject: {
			type: "appointment",
			id: item.id,
			state: startsAt.toISOString(),
		},
		needsRecheck: true,
		// Pode ter vindo de agente, e ninguém confirmou.
		inAppOnly: item.status === "proposed",
		expiresAt: startsAt,
	};
}
