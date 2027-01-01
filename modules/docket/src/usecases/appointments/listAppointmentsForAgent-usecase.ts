import {
	AppError,
	addDays,
	type CivilDate,
	daysBetween,
	type RequestContext,
	today,
} from "@rito/module-kit";
import type { ListAppointmentsUseCase } from "./listAppointments-usecase.ts";

const LIST_LIMIT = 50;
const MAX_RANGE_DAYS = 92;

/** Sem datas, os próximos 30 dias. O período tem teto para a resposta não estourar. */
export class ListAppointmentsForAgentUseCase {
	readonly #listAppointments: ListAppointmentsUseCase;

	constructor(deps: { listAppointments: ListAppointmentsUseCase }) {
		this.#listAppointments = deps.listAppointments;
	}

	async execute(
		ctx: RequestContext,
		input: {
			from?: CivilDate | undefined;
			to?: CivilDate | undefined;
			caseId?: string | undefined;
		},
	) {
		const from = input.from ?? today();
		const to = input.to ?? addDays(from, 30);
		if (daysBetween(from, to) > MAX_RANGE_DAYS) {
			throw new AppError("invalid_input", "Peça no máximo 92 dias por vez.");
		}
		const { items, total } = await this.#listAppointments.execute(ctx, {
			from,
			to,
			caseId: input.caseId,
			page: 1,
			pageSize: LIST_LIMIT,
		});
		return { from, to, total, items };
	}
}
