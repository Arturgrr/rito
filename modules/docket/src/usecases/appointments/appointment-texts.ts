import { hideTaxIds, type RequestContext } from "@rito/module-kit";
import type { AppointmentRecord } from "../../repositories/appointment-repository.ts";
import { officeIso } from "./office-time.ts";

export const KIND_LABELS = {
	hearing: "Audiência",
	meeting: "Reunião",
	expert_examination: "Perícia",
	other: "Compromisso",
} as const;

/** `10/03/2026 14:00`, ou só o dia quando é o dia inteiro. */
export function describeStart(
	row: Pick<AppointmentRecord, "startsAt" | "allDay">,
): string {
	const iso = officeIso(row.startsAt);
	const day = iso.slice(0, 10).split("-").reverse().join("/");
	return row.allDay ? day : `${day} ${iso.slice(11, 16)}`;
}

/** Texto livre pode ter CPF ou CNPJ digitado; para agente de IA ele sai oculto. */
export function textFor(ctx: RequestContext, text: string): string {
	return ctx.actor.kind === "agent" ? hideTaxIds(text) : text;
}

export function textsFor(
	ctx: RequestContext,
	row: AppointmentRecord,
): AppointmentRecord {
	return {
		...row,
		title: textFor(ctx, row.title),
		location: row.location && textFor(ctx, row.location),
		notes: row.notes && textFor(ctx, row.notes),
	};
}
