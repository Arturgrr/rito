import type { CasesApi } from "@rito/contracts";
import type { Logger, RequestContext } from "@rito/module-kit";
import type { NoticeRecord } from "../../repositories/notice-repository.ts";

/** Só enfeita a tela: se `cases` falhar, as publicações aparecem sem o título. */
export async function caseTitles(
	{ cases, logger }: { cases: CasesApi; logger: Logger },
	ctx: RequestContext,
	rows: readonly NoticeRecord[],
): Promise<(notice: NoticeRecord) => string | null> {
	const titles = new Map<string, string>();
	const ids = new Set(rows.flatMap((row) => (row.caseId ? [row.caseId] : [])));
	if (ids.size > 0) {
		try {
			for (const { id, title } of await cases.getByIds(ctx, [...ids])) {
				titles.set(id, title);
			}
		} catch (error) {
			logger.error({ err: error }, "case titles unavailable");
		}
	}
	return ({ caseId }) => (caseId ? (titles.get(caseId) ?? null) : null);
}
