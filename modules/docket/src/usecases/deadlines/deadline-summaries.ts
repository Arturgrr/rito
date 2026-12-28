import type { CasesApi, DeadlineSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import {
	type DeadlineFilter,
	DeadlineRepository,
} from "../../repositories/deadline-repository.ts";
import { toDeadlineView } from "./deadline-views.ts";
import { visibleCases } from "./visibility.ts";

/** Todos os prazos do filtro, sem paginar, no formato que os outros módulos recebem. */
export async function summarizeDeadlines(
	deps: { db: ModuleDb; cases: CasesApi },
	ctx: RequestContext,
	filter: DeadlineFilter,
): Promise<DeadlineSummary[]> {
	const visible = await visibleCases(deps, ctx);
	const rows = await deps.db.run(ctx, ({ tx }) =>
		new DeadlineRepository(tx).listAll(filter, visible),
	);
	return rows.map((row) => {
		const view = toDeadlineView(ctx, row, new Map());
		return {
			id: view.id,
			title: view.title,
			status: view.status,
			dueOn: view.dueOn,
			earliestOn: view.earliestOn,
			needsReading: view.needsReading,
			noticeId: view.noticeId,
			cnjNumber: view.cnjNumber,
			caseId: view.caseId,
			warnings: view.warnings,
		};
	});
}
