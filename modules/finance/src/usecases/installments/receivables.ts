import type { CivilDate, RequestContext } from "@rito/module-kit";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import {
	assertFinanceAccess,
	caseVisibilityFor,
	textFor,
} from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { toInstallmentView } from "./installment-views.ts";

/** Parcelas em aberto que quem pergunta pode ver, com vencimento até `until`. */
export async function loadReceivables(
	deps: FinanceUseCaseDeps,
	ctx: RequestContext,
	input: { until: CivilDate; overdueOnly: boolean },
) {
	assertFinanceAccess(ctx);
	const visibility = await caseVisibilityFor(deps, ctx);
	const rows = await deps.db.run(ctx, ({ tx }) =>
		new InstallmentRepository(tx).listReceivable(
			{
				until: input.until,
				overdueOn: input.overdueOnly ? todayOf(deps) : undefined,
			},
			visibility,
		),
	);
	const today = todayOf(deps);
	return rows.map((row) => {
		const view = toInstallmentView(row, today);
		return { ...view, description: textFor(ctx, view.description) };
	});
}
