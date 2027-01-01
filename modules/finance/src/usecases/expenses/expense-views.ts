import { notFound, type RequestContext } from "@rito/module-kit";
import type { ExpenseRecord } from "../../repositories/expense-repository.ts";
import { withNames } from "../client-and-case.ts";
import { textFor } from "../finance-access.ts";
import type { FinanceUseCaseDeps } from "../finance-deps.ts";

export async function toExpenseViews(
	deps: FinanceUseCaseDeps,
	ctx: RequestContext,
	rows: readonly ExpenseRecord[],
) {
	return (await withNames(deps, ctx, rows)).map((row) => ({
		id: row.id,
		description: textFor(ctx, row.description),
		amountCents: row.amountCents,
		spentOn: row.spentOn,
		clientId: row.clientId,
		clientName: row.clientName,
		caseId: row.caseId,
		caseTitle: row.caseTitle,
		reimbursable: row.reimbursable,
		cancelledAt: row.cancelledAt?.toISOString() ?? null,
		cancelReason: row.cancelReason,
	}));
}

export async function toExpenseView(
	deps: FinanceUseCaseDeps,
	ctx: RequestContext,
	row: ExpenseRecord | undefined,
) {
	const [view] = row ? await toExpenseViews(deps, ctx, [row]) : [];
	if (!view) throw notFound("Despesa");
	return view;
}
