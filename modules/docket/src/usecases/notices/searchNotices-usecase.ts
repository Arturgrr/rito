import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import {
	type NoticeFilter,
	type NoticeRecord,
	NoticeRepository,
} from "../../repositories/notice-repository.ts";
import { agentVisibility, type NoticeView } from "./agent-visibility.ts";
import { textFor } from "./notice-views.ts";
import { normalized } from "./plain-text.ts";

const AGENT_BATCH = 50;
const AGENT_MAX_SCAN = 1_000;

export interface NoticeSearch {
	items: NoticeView[];
	more: boolean;
	/** Há publicação sem caso que a busca por texto não olhou. */
	unsearched: boolean;
}

/** As mais novas que este autor pode ver, sem total: ele contaria publicação oculta. */
export class SearchNoticesUseCase {
	readonly #db: ModuleDb;
	readonly #cases: CasesApi;

	constructor(deps: { db: ModuleDb; cases: CasesApi }) {
		this.#db = deps.db;
		this.#cases = deps.cases;
	}

	async execute(
		ctx: RequestContext,
		filter: NoticeFilter,
		limit: number,
	): Promise<NoticeSearch> {
		if (ctx.actor.kind === "agent") {
			return this.#searchForAgent(ctx, filter, limit);
		}
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new NoticeRepository(tx).list(filter, { limit: limit + 1, offset: 0 }),
		);
		return {
			items: rows
				.slice(0, limit)
				.map((notice) => ({ notice, withheld: false })),
			more: rows.length > limit,
			unsearched: false,
		};
	}

	/**
	 * Lista só o que o agente pode ver, sem revelar quantas foram ocultadas. A busca por texto compara com o que
	 * ele recebe, já sem CPF: comparar com o original deixaria descobrir o CPF por tentativas.
	 */
	async #searchForAgent(
		ctx: RequestContext,
		{ text, ...filter }: NoticeFilter,
		limit: number,
	): Promise<NoticeSearch> {
		const view = agentVisibility(this.#cases, ctx);
		const items: NoticeView[] = [];
		let unsearched = false;
		for (let offset = 0; offset < AGENT_MAX_SCAN; offset += AGENT_BATCH) {
			const batch = await this.#db.run(ctx, ({ tx }) =>
				new NoticeRepository(tx).list(filter, { limit: AGENT_BATCH, offset }),
			);
			for (const row of batch) {
				const visible = await view(row);
				if (!visible) continue;
				if (text !== undefined) {
					if (visible.withheld) unsearched = true;
					if (visible.withheld || !mentions(ctx, visible.notice, text)) {
						continue;
					}
				}
				if (items.length === limit) return { items, more: true, unsearched };
				items.push(visible);
			}
			if (batch.length < AGENT_BATCH) {
				return { items, more: false, unsearched };
			}
		}
		return { items, more: true, unsearched };
	}
}

function mentions(ctx: RequestContext, notice: NoticeRecord, text: string) {
	const wanted = normalized(text);
	const digits = text.replace(/[.\-\s]/g, "");
	return (
		[notice.text, notice.court ?? "", notice.kind].some((field) =>
			normalized(textFor(ctx, field)).includes(wanted),
		) ||
		(/^\d{4,20}$/.test(digits) && notice.cnjNumber?.includes(digits) === true)
	);
}
