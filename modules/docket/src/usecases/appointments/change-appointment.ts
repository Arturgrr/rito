import type { UnitOfWork } from "@rito/db";
import {
	AppError,
	actorUserId,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import {
	type AppointmentRecord,
	AppointmentRepository,
	type NewAppointment,
	type NewAppointmentChange,
} from "../../repositories/appointment-repository.ts";
import {
	type AppointmentDeps,
	loadAppointmentDetail,
} from "./appointment-detail.ts";
import { describeStart, KIND_LABELS } from "./appointment-texts.ts";

const STATUS_LABELS = {
	proposed: "uma proposta ainda não confirmada",
	scheduled: "um compromisso já agendado",
	done: "um compromisso já realizado",
	cancelled: "um compromisso cancelado",
} as const;

interface ChangeStep {
	/** Como estava, já travado. */
	before: AppointmentRecord;
	save(patch: Partial<NewAppointment>): Promise<AppointmentRecord>;
	publish: UnitOfWork["publish"];
}

interface ChangeResult {
	action: NewAppointmentChange["action"];
	/** O que aconteceu, para a trilha. */
	did: string;
	row: AppointmentRecord;
	reason?: string | null;
}

/** Trava a linha, confere a situação e grava mudança, histórico e trilha juntos. */
export async function changeAppointment(
	deps: AppointmentDeps,
	ctx: RequestContext,
	id: string,
	allowed: readonly AppointmentRecord["status"][],
	/** Devolve `undefined` se não havia o que mudar: aí nada entra no histórico. */
	work: (step: ChangeStep) => Promise<ChangeResult | undefined>,
) {
	const userId = actorUserId(ctx);
	if (!userId) throw new Error("change requires a person");
	await deps.db.run(ctx, async ({ tx, publish, audit }) => {
		const appointments = new AppointmentRepository(tx);
		const before = await appointments.findById(id, { lock: true });
		if (!before) throw notFound("Compromisso");
		if (!allowed.includes(before.status)) {
			throw new AppError(
				"conflict",
				`Não dá para fazer isso com ${STATUS_LABELS[before.status]}. Atualize a tela.`,
			);
		}
		const result = await work({
			before,
			publish,
			async save(patch) {
				const row = await appointments.update(id, patch);
				if (!row) throw notFound("Compromisso");
				return row;
			},
		});
		if (!result) return;
		const moved = result.action === "rescheduled";
		await appointments.addChange({
			tenantId: ctx.tenantId,
			appointmentId: id,
			action: result.action,
			userId,
			reason: result.reason ?? null,
			previousStartsAt: moved ? before.startsAt : null,
			previousEndsAt: moved ? before.endsAt : null,
		});
		await audit({
			action: `appointment.${result.action}`,
			entityType: "appointment",
			entityId: id,
			summary: `${KIND_LABELS[result.row.kind]} de ${describeStart(before)}: ${result.did}.`,
		});
	});
	return loadAppointmentDetail(deps, ctx, id);
}
