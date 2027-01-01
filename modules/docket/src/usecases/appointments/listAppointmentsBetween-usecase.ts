import type { AppointmentSummary } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import {
	type AppointmentFilter,
	AppointmentRepository,
} from "../../repositories/appointment-repository.ts";
import type { AppointmentDeps } from "./appointment-detail.ts";
import { textsFor } from "./appointment-texts.ts";
import { visibilityFor } from "./appointment-visibility.ts";
import { officeIso, periodBetween } from "./office-time.ts";

/** Sem os cancelados. Inclui propostas: confira `status` antes de tratar como certo. */
export class ListAppointmentsBetweenUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		range: { from: string; to: string },
	): Promise<AppointmentSummary[]> {
		const filter: AppointmentFilter = {
			period: periodBetween(range),
			status: "not_cancelled",
		};
		const visibility = await visibilityFor(this.#deps, ctx, filter);
		const rows = await this.#deps.db.run(ctx, ({ tx }) =>
			new AppointmentRepository(tx).listAll(filter, visibility),
		);
		return rows
			.map((stored) => textsFor(ctx, stored))
			.map((row) => ({
				id: row.id,
				title: row.title,
				kind: row.kind,
				status: row.status,
				startsAt: officeIso(row.startsAt),
				endsAt: officeIso(row.endsAt),
				location: row.location ?? row.videoUrl,
				caseId: row.caseId,
			}));
	}
}
