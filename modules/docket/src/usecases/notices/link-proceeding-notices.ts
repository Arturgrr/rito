import type { UnitOfWork } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { NoticeRepository } from "../../repositories/notice-repository.ts";
import { recordLink } from "./notice-records.ts";

/** Liga as publicações ao processo, na transação de quem chama, e avisa de cada uma que mudou. */
export async function linkProceedingNotices(
	ctx: RequestContext,
	uow: UnitOfWork,
	proceeding: { id: string; caseId: string; cnjNumber: string },
): Promise<void> {
	const linked = await new NoticeRepository(uow.tx).linkToProceeding(
		proceeding,
	);
	for (const row of linked) await recordLink(ctx, uow, row, null);
}
