import type { CaseSummary, CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { NoticeRepository } from "../../repositories/notice-repository.ts";
import { recordLink } from "./notice-records.ts";
import { requireNotice } from "./notice-rules.ts";
import { nameOf } from "./notice-views.ts";
import type { ReportPendingSecrecyUseCase } from "./reportPendingSecrecy-usecase.ts";

/** Vínculo escolhido por uma pessoa: vale mais que o automático, inclusive o "sem caso". */
export class LinkCourtNoticeUseCase {
	readonly #db: ModuleDb;
	readonly #cases: CasesApi;
	readonly #reportPendingSecrecy: ReportPendingSecrecyUseCase;

	constructor(deps: {
		db: ModuleDb;
		cases: CasesApi;
		reportPendingSecrecy: ReportPendingSecrecyUseCase;
	}) {
		this.#db = deps.db;
		this.#cases = deps.cases;
		this.#reportPendingSecrecy = deps.reportPendingSecrecy;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		{
			caseId,
			proceedingId,
		}: {
			caseId: string | null;
			proceedingId: string | null;
		},
	): Promise<void> {
		assertHuman(ctx, "notice.link");
		const { userId } = ctx.actor;
		const owner = caseId ? await this.#cases.require(ctx, caseId) : null;
		if (proceedingId) assertProceedingOf(owner, proceedingId);
		await this.#db.run(ctx, async (uow) => {
			const notices = new NoticeRepository(uow.tx);
			const before = await requireNotice(notices, id, { lock: true });
			const changed =
				before.caseId !== caseId || before.proceedingId !== proceedingId;
			const after = await notices.update(id, {
				caseId,
				proceedingId,
				linkedBy: userId,
				...(changed ? { sealReportedAt: null } : {}),
			});
			if (!after) throw notFound("Publicação");
			// Confirmar o vínculo automático também é escolha: a partir daí o número do processo não o muda.
			if (!changed && before.linkedBy) return;
			await recordLink(ctx, uow, after, userId);
			await uow.audit({
				action: caseId ? "notice.linked" : "notice.unlinked",
				entityType: "notice",
				entityId: id,
				summary: caseId
					? `${nameOf(after)} foi vinculada a um caso.`
					: `${nameOf(after)} foi desvinculada do caso.`,
			});
		});
		await this.#reportPendingSecrecy.execute(ctx);
	}
}

function assertProceedingOf(owner: CaseSummary | null, proceedingId: string) {
	if (!owner?.proceedings.some(({ id }) => id === proceedingId)) {
		throw new AppError("invalid_input", "O processo não é deste caso.");
	}
}
