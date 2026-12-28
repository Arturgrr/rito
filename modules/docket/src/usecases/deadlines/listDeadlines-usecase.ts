import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { Logger, RequestContext } from "@rito/module-kit";
import {
	type DeadlineFilter,
	type DeadlineOrder,
	DeadlineRepository,
} from "../../repositories/deadline-repository.ts";
import { toDeadlineViews } from "./deadline-views.ts";
import { visibleCases } from "./visibility.ts";

interface Deps {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}

export class ListDeadlinesUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		filter: DeadlineFilter,
		page: { page: number; pageSize: number },
		order: DeadlineOrder = "earliest",
	) {
		const visible = await visibleCases(this.#deps, ctx);
		const { rows, total } = await this.#deps.db.run(ctx, ({ tx }) =>
			new DeadlineRepository(tx).list(filter, visible, order, page),
		);
		return {
			items: await toDeadlineViews(this.#deps, ctx, rows),
			total,
			...page,
		};
	}
}
