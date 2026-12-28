import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { type Logger, notFound, type RequestContext } from "@rito/module-kit";
import {
	type NoticeCommunicationRecord,
	NoticeCommunicationRepository,
} from "../../repositories/notice-communication-repository.ts";
import {
	type NoticeHistoryRecord,
	NoticeRepository,
} from "../../repositories/notice-repository.ts";
import { agentVisibility, type NoticeView } from "./agent-visibility.ts";
import { caseTitles } from "./case-titles.ts";
import { requireNotice } from "./notice-rules.ts";

export interface NoticeDetail extends NoticeView {
	caseTitle: string | null;
	communications: NoticeCommunicationRecord[];
	history: NoticeHistoryRecord[];
}

/** A publicação completa, até onde este autor pode ver. */
export async function loadNotice(
	deps: { db: ModuleDb; cases: CasesApi; logger: Logger },
	ctx: RequestContext,
	id: string,
): Promise<NoticeDetail> {
	const detail = await deps.db.run(ctx, async ({ tx }) => {
		const notices = new NoticeRepository(tx);
		return {
			notice: await requireNotice(notices, id),
			communications: await new NoticeCommunicationRepository(tx).listByNotice(
				id,
			),
			history: await notices.listHistory(id),
		};
	});
	const { notice } = detail;
	const view =
		ctx.actor.kind === "agent"
			? await agentVisibility(deps.cases, ctx)(notice)
			: { notice, withheld: false };
	if (!view) throw notFound("Publicação");
	if (view.withheld) {
		return { ...view, caseTitle: null, communications: [], history: [] };
	}
	const titleOf = await caseTitles(deps, ctx, [notice]);
	return { ...detail, ...view, caseTitle: titleOf(notice) };
}
