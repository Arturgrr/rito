import { addDays, type RequestContext, today } from "@rito/module-kit";
import {
	type DeadlineFilter,
	type DeadlineOrder,
	PENDING,
} from "../../repositories/deadline-repository.ts";
import type { ListDeadlinesUseCase } from "./listDeadlines-usecase.ts";

/**
 * Painel de agora, hoje e próximos 7 dias. O que ainda é só leitura fica à parte em `readings`, para a data
 * provisória não esconder prazo de verdade; `total` conta tudo, mesmo o que não coube em `items`.
 */
export class GetDeadlineBoardUseCase {
	readonly #listDeadlines: ListDeadlinesUseCase;

	constructor(deps: { listDeadlines: ListDeadlinesUseCase }) {
		this.#listDeadlines = deps.listDeadlines;
	}

	async execute(ctx: RequestContext) {
		const now = today();
		const section = async (filter: DeadlineFilter, order?: DeadlineOrder) => {
			const { items, total } = await this.#listDeadlines.execute(
				ctx,
				{ needsReading: false, ...filter },
				{ page: 1, pageSize: 100 },
				order,
			);
			return { items, total };
		};
		return {
			today: now,
			overdue: await section({ overdue: true }, "rescue"),
			dueToday: await section({ status: PENDING, from: now, to: now }),
			nextSevenDays: await section({
				status: PENDING,
				from: addDays(now, 1),
				to: addDays(now, 7),
			}),
			toConfirm: await section({ status: ["proposed"] }),
			readings: await section({ needsReading: true }, "newest"),
		};
	}
}
