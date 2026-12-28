import { appointmentProposed } from "@rito/contracts";
import { actorUserId, type RequestContext } from "@rito/module-kit";
import {
	AppointmentRepository,
	type NewAppointment,
} from "../../repositories/appointment-repository.ts";
import {
	type AppointmentDeps,
	loadAppointmentDetail,
} from "./appointment-detail.ts";
import { announceScheduled, appointmentEvent } from "./appointment-events.ts";
import { resolveWhen, type When } from "./appointment-period.ts";
import { describeStart, KIND_LABELS } from "./appointment-texts.ts";

export interface AppointmentDetails {
	title: string;
	kind: NewAppointment["kind"];
	location: string | null;
	videoUrl: string | null;
	caseId: string | null;
	notes: string | null;
}

export async function addAppointment(
	deps: AppointmentDeps,
	ctx: RequestContext,
	data: AppointmentDetails & { when: When },
	status: "proposed" | "scheduled",
) {
	const { when, ...details } = data;
	const period = resolveWhen(when);
	if (data.caseId) await deps.cases.require(ctx, data.caseId);
	const id = await deps.db.run(ctx, async (uow) => {
		const row = await new AppointmentRepository(uow.tx).create({
			...details,
			...period,
			allDay: when.allDay,
			status,
			tenantId: ctx.tenantId,
			createdByUserId: actorUserId(ctx),
			proposedByClientId:
				ctx.actor.kind === "agent" ? ctx.actor.clientId : null,
		});
		if (status === "scheduled") await announceScheduled(uow, row);
		else await uow.publish(appointmentProposed, appointmentEvent(row));
		await uow.audit({
			action: `appointment.${status}`,
			entityType: "appointment",
			entityId: row.id,
			summary: `${KIND_LABELS[row.kind]} de ${describeStart(row)} ${status === "scheduled" ? "entrou na agenda" : "foi proposta e aguarda confirmação"}.`,
		});
		return row.id;
	});
	return loadAppointmentDetail(deps, ctx, id);
}
