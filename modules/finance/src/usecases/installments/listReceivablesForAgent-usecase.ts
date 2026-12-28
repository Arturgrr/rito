import { addDays, type CivilDate, type RequestContext } from "@rito/module-kit";
import { withNames } from "../client-and-case.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { loadReceivables } from "./receivables.ts";

/** Sem data, vai até 30 dias à frente. As vencidas sempre entram. */
export class ListReceivablesForAgentUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		input: { until?: CivilDate | undefined; overdueOnly: boolean },
	) {
		const until = input.until ?? addDays(todayOf(this.#deps), 30);
		const rows = await loadReceivables(this.#deps, ctx, {
			until,
			overdueOnly: input.overdueOnly,
		});
		return {
			until,
			totalOpenCents: rows.reduce((sum, row) => sum + row.openCents, 0),
			receivables: await withNames(this.#deps, ctx, rows),
		};
	}
}
