import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { type Logger, notFound, type RequestContext } from "@rito/module-kit";
import {
	type AppointmentFilter,
	type AppointmentRecord,
	AppointmentRepository,
} from "../../repositories/appointment-repository.ts";
import {
	toAppointmentViews,
	toChangeView,
	toConflictView,
} from "./appointment-views.ts";
import { visibilityFor } from "./appointment-visibility.ts";

export interface AppointmentDeps {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}

export async function loadAppointmentDetail(
	deps: AppointmentDeps,
	ctx: RequestContext,
	id: string,
) {
	const { row, changes } = await deps.db.run(ctx, async ({ tx }) => {
		const appointments = new AppointmentRepository(tx);
		const row = await appointments.findById(id);
		if (!row) throw notFound("Compromisso");
		return { row, changes: await appointments.listChanges(id) };
	});
	const [appointment] = await toAppointmentViews(deps, ctx, [row]);
	if (!appointment) throw notFound("Compromisso");
	return {
		...appointment,
		conflicts: await conflictsOf(deps, ctx, row),
		history: changes.map(toChangeView),
	};
}

/** Choque de horário só avisa, nunca impede: a pauta do fórum não espera a agenda. */
async function conflictsOf(
	deps: AppointmentDeps,
	ctx: RequestContext,
	row: AppointmentRecord,
) {
	if (row.status === "done" || row.status === "cancelled") return [];
	const filter: AppointmentFilter = {
		period: row,
		exceptId: row.id,
		status: "pending",
	};
	const visibility = await visibilityFor(deps, ctx, filter);
	const rows = await deps.db.run(ctx, ({ tx }) =>
		new AppointmentRepository(tx).listAll(filter, visibility, { limit: 20 }),
	);
	return rows.map((conflict) => toConflictView(ctx, conflict));
}
