import type { InstallmentSummary } from "@rito/contracts";
import type { CivilDate, RequestContext } from "@rito/module-kit";
import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import { loadReceivables } from "./receivables.ts";

/** Para os outros módulos: parcelas não pagas com vencimento até a data. */
export class ListReceivablesUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		{ until }: { until: CivilDate },
	): Promise<InstallmentSummary[]> {
		const rows = await loadReceivables(this.#deps, ctx, {
			until,
			overdueOnly: false,
		});
		return rows.map((row) => ({
			id: row.id,
			clientId: row.clientId,
			caseId: row.caseId,
			description: row.description,
			amountCents: row.amountCents,
			paidCents: row.paidCents,
			dueOn: row.dueOn,
			paidOn: row.paidOn,
		}));
	}
}
