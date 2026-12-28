import type { NoticeSummary } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { toNoticeSummary } from "./notice-views.ts";
import type { SearchNoticesUseCase } from "./searchNotices-usecase.ts";

export class ListUnhandledNoticesUseCase {
	readonly #searchNotices: SearchNoticesUseCase;

	constructor(deps: { searchNotices: SearchNoticesUseCase }) {
		this.#searchNotices = deps.searchNotices;
	}

	async execute(ctx: RequestContext, limit: number): Promise<NoticeSummary[]> {
		const { items } = await this.#searchNotices.execute(
			ctx,
			{ handled: false },
			limit,
		);
		return items.map(({ notice }) => toNoticeSummary(ctx, notice));
	}
}
