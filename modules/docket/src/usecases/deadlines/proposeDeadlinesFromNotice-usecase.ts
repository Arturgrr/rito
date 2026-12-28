import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type {
	EventEnvelope,
	JobQueue,
	Logger,
	RequestContext,
} from "@rito/module-kit";
import { NoticeStateRepository } from "../../repositories/notice-state-repository.ts";
import type { DismissHandledDeadlinesUseCase } from "./dismissHandledDeadlines-usecase.ts";
import { readProposals } from "./notice-reading/notice-proposals.ts";
import {
	findNoticeCase,
	insertProposal,
	markSecret,
	type Notice,
	recheckNotice,
	termContextOf,
} from "./notice-rules.ts";
import type { SyncDeadlineCasesUseCase } from "./syncDeadlineCases-usecase.ts";

interface Deps {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
	jobs: JobQueue;
	syncDeadlineCases: SyncDeadlineCasesUseCase;
	dismissHandledDeadlines: DismissHandledDeadlinesUseCase;
}

/** Lê a publicação que chegou e propõe os prazos dela. */
export class ProposeDeadlinesFromNoticeUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventEnvelope<Notice>,
	): Promise<void> {
		const notice = event.payload;
		const found = await findNoticeCase(this.#deps, ctx, notice);
		const proposals = readProposals(notice);
		await this.#deps.db.runOnce(
			ctx,
			event,
			"propose-deadlines",
			async (uow) => {
				const { tx } = uow;
				const notices = new NoticeStateRepository(tx);
				// A mesma publicação em outro evento não pode duplicar nem mexer no que já foi decidido.
				const state = await notices.lock({
					tenantId: ctx.tenantId,
					noticeId: notice.noticeId,
				});
				const secret = await markSecret(tx, state, notice.secret);
				if (state.proposedAt) return;
				await notices.update(state.id, { proposedAt: new Date() });
				const context = await termContextOf(tx, notice, found);
				for (const proposal of proposals(context)) {
					await insertProposal(ctx, uow, notice, {
						proposal,
						caseId: state.linkedByPerson ? state.linkedCaseId : found.caseId,
						secret,
					});
				}
			},
		);
		await this.#deps.dismissHandledDeadlines.execute(ctx, notice.noticeId);
		await recheckNotice(this.#deps, ctx, notice.noticeId, found);
	}
}
