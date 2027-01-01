import type { CasesApi } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import type { NoticeFilter } from "../../repositories/notice-repository.ts";
import type { ListSourceStatusesUseCase } from "../court-sync/listSourceStatuses-usecase.ts";
import { freshnessOf } from "../court-sync/sync-freshness.ts";
import { existenceOf } from "./agent-notice-views.ts";
import { isDoubtful, toNoticeSummary } from "./notice-views.ts";
import type { SearchNoticesUseCase } from "./searchNotices-usecase.ts";

/** Lista para o agente de IA, sempre com o aviso de quanto dá para confiar nela. */
export class ListNoticesForAgentUseCase {
	readonly #cases: CasesApi;
	readonly #searchNotices: SearchNoticesUseCase;
	readonly #listSourceStatuses: ListSourceStatusesUseCase;

	constructor(deps: {
		cases: CasesApi;
		searchNotices: SearchNoticesUseCase;
		listSourceStatuses: ListSourceStatusesUseCase;
	}) {
		this.#cases = deps.cases;
		this.#searchNotices = deps.searchNotices;
		this.#listSourceStatuses = deps.listSourceStatuses;
	}

	async execute(ctx: RequestContext, filter: NoticeFilter, limit: number) {
		if (filter.caseId) await this.#cases.require(ctx, filter.caseId);
		const { items, more, unsearched } = await this.#searchNotices.execute(
			ctx,
			filter,
			limit,
		);
		return {
			notices: items.map((item) =>
				item.withheld
					? existenceOf(item)
					: {
							...toNoticeSummary(ctx, item.notice),
							status: item.notice.status,
							ownershipDoubtful: isDoubtful(item.notice),
							republication: item.notice.republicationOf !== null,
						},
			),
			more,
			unlinkedNotSearched: unsearched,
			freshness: freshnessOf(await this.#listSourceStatuses.execute(ctx)),
		};
	}
}
