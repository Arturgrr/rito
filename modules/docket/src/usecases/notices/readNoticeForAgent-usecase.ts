import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { Logger, RequestContext } from "@rito/module-kit";
import { existenceOf } from "./agent-notice-views.ts";
import { loadNotice } from "./load-notice.ts";
import { isDoubtful, textFor, toNoticeSummary } from "./notice-views.ts";

const MAX_TEXT = 12_000;

/** O texto em partes, para o agente de IA. */
export class ReadNoticeForAgentUseCase {
	readonly #deps: { db: ModuleDb; cases: CasesApi; logger: Logger };

	constructor(deps: { db: ModuleDb; cases: CasesApi; logger: Logger }) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, offset: number) {
		const detail = await loadNotice(this.#deps, ctx, id);
		if (detail.withheld) return existenceOf(detail);
		const { notice, history } = detail;
		const text = textFor(ctx, notice.text);
		const end = offset + MAX_TEXT;
		const { excerpt: _, ...summary } = toNoticeSummary(ctx, notice);
		return {
			...summary,
			status: notice.status,
			ownershipDoubtful: isDoubtful(notice),
			court: notice.court,
			documentType: notice.documentType,
			link: notice.link,
			republicationOf: notice.republicationOf,
			dateWarnings: notice.dateWarnings,
			changedByCourt: history
				.filter(({ action }) =>
					["rectified", "cancelled", "reactivated", "copy_received"].includes(
						action,
					),
				)
				.map(({ action, createdAt }) => ({
					action,
					at: createdAt.toISOString(),
				})),
			text: text.slice(offset, end),
			nextOffset: end < text.length ? end : null,
		};
	}
}
