import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	assertHuman,
	type Logger,
	type RequestContext,
} from "@rito/module-kit";
import {
	type NoticeFilter,
	NoticeRepository,
} from "../../repositories/notice-repository.ts";
import { caseTitles } from "./case-titles.ts";
import { toNoticeItem } from "./notice-views.ts";

export class ListCourtNoticesUseCase {
	readonly #db: ModuleDb;
	readonly #cases: CasesApi;
	readonly #logger: Logger;

	constructor(deps: { db: ModuleDb; cases: CasesApi; logger: Logger }) {
		this.#db = deps.db;
		this.#cases = deps.cases;
		this.#logger = deps.logger;
	}

	async execute(
		ctx: RequestContext,
		filter: NoticeFilter,
		{ page, pageSize }: { page: number; pageSize: number },
	) {
		// O total contaria publicação oculta; agente usa a ferramenta dele.
		assertHuman(ctx, "notice.page");
		const { rows, total } = await this.#db.run(ctx, async ({ tx }) => {
			const notices = new NoticeRepository(tx);
			const total = await notices.count(filter);
			const rows = await notices.list(filter, {
				limit: pageSize,
				offset: (page - 1) * pageSize,
			});
			return { rows, total };
		});
		const titleOf = await caseTitles(
			{ cases: this.#cases, logger: this.#logger },
			ctx,
			rows,
		);
		return {
			items: rows.map((row) => toNoticeItem(ctx, row, titleOf(row))),
			total,
			page,
			pageSize,
		};
	}
}
