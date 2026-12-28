import type { RequestContext } from "@rito/module-kit";
import {
	type AppointmentFilter,
	type AppointmentRecord,
	AppointmentRepository,
} from "../../repositories/appointment-repository.ts";
import type { AppointmentDeps } from "./appointment-detail.ts";
import { toAppointmentViews } from "./appointment-views.ts";
import { visibilityFor } from "./appointment-visibility.ts";
import { periodBetween } from "./office-time.ts";

export class ListAppointmentsUseCase {
	readonly #deps: AppointmentDeps;

	constructor(deps: AppointmentDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		input: {
			from: string;
			to: string;
			caseId?: string | undefined;
			/** Sem situação, vem tudo menos o cancelado. */
			status?: AppointmentRecord["status"] | undefined;
			page: number;
			pageSize: number;
		},
	) {
		const { page, pageSize } = input;
		const filter: AppointmentFilter = {
			period: periodBetween(input),
			caseId: input.caseId,
			status: input.status ?? "not_cancelled",
		};
		const visibility = await visibilityFor(this.#deps, ctx, filter);
		const { rows, total } = await this.#deps.db.run(ctx, ({ tx }) =>
			new AppointmentRepository(tx).list(filter, visibility, {
				page,
				pageSize,
			}),
		);
		return {
			items: await toAppointmentViews(this.#deps, ctx, rows),
			total,
			page,
			pageSize,
		};
	}
}
