import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { type Logger, notFound, type RequestContext } from "@rito/module-kit";
import { DeadlineHistoryRepository } from "../../repositories/deadline-history-repository.ts";
import { DeadlineRepository } from "../../repositories/deadline-repository.ts";
import { toDeadlineViews } from "./deadline-views.ts";
import { textFor, visibleCases } from "./visibility.ts";

interface Deps {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}

export type DeadlineDetail = Awaited<ReturnType<GetDeadlineUseCase["execute"]>>;

export class GetDeadlineUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string) {
		const visible = await visibleCases(this.#deps, ctx);
		const { row, history, related } = await this.#deps.db.run(
			ctx,
			async ({ tx }) => {
				const deadlines = new DeadlineRepository(tx);
				const row = await deadlines.findVisible(id, visible);
				if (!row) throw notFound("Prazo");
				const history = await new DeadlineHistoryRepository(tx).listByDeadline(
					id,
				);
				const related = row.readable
					? await deadlines.listRelated(row, visible)
					: [];
				return { row, history, related };
			},
		);
		const [view, ...relatedViews] = await toDeadlineViews(this.#deps, ctx, [
			row,
			...related,
		]);
		if (!view) throw new Error("deadline view failed");
		const masked = !row.readable;
		const show = textFor(ctx);
		return {
			...view,
			// Conta de horas ou provisória não é "N dias"; `basis` diz qual é o caso.
			calculation:
				masked || view.basis !== "calculated" ? null : row.calculation,
			/** Outros prazos da mesma publicação, da original ou das republicações dela. */
			related: relatedViews.map((item, index) => ({
				relation:
					row.noticeId && related[index]?.noticeId === row.noticeId
						? ("same_notice" as const)
						: ("republication" as const),
				id: item.id,
				title: item.title,
				status: item.status,
				dueOn: item.dueOn,
				earliestOn: item.earliestOn,
			})),
			history: history.map((entry) => ({
				action: entry.action,
				actorKind: entry.actorKind,
				actorUserId: entry.actorUserId,
				changes: masked
					? {}
					: Object.fromEntries(
							Object.entries(entry.changes).map(([field, { from, to }]) => [
								field,
								{ from: show(from), to: show(to) },
							]),
						),
				reason: masked ? null : show(entry.reason),
				occurredAt: entry.occurredAt.toISOString(),
			})),
		};
	}
}
