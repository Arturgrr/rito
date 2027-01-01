import type { noticeLinked } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { EventEnvelope, RequestContext } from "@rito/module-kit";
import type { z } from "zod";
import { NoticeStateRepository } from "../../repositories/notice-state-repository.ts";
import { markSecret } from "./notice-rules.ts";
import type { SyncDeadlineCasesUseCase } from "./syncDeadlineCases-usecase.ts";

interface Deps {
	db: ModuleDb;
	syncDeadlineCases: SyncDeadlineCasesUseCase;
}

/** A publicação foi ligada a um caso, ou desligada: os prazos dela acompanham. */
export class FollowNoticeLinkUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventEnvelope<z.output<(typeof noticeLinked)["schema"]>>,
	): Promise<void> {
		const { noticeId, caseId, chosenByPerson, secret } = event.payload;
		const linkedAt = new Date(event.occurredAt);
		await this.#deps.db.runOnce(
			ctx,
			event,
			"follow-notice-link",
			async ({ tx }) => {
				const notices = new NoticeStateRepository(tx);
				const state = await notices.lock({ tenantId: ctx.tenantId, noticeId });
				await markSecret(tx, state, secret);
				if (state.linkedAt && state.linkedAt > linkedAt) return;
				// Ligação automática desfaz a escolha anterior: o tribunal trocou o número do processo.
				await notices.update(state.id, {
					linkedAt,
					linkedCaseId: caseId,
					linkedByPerson: chosenByPerson,
				});
			},
		);
		await this.#deps.syncDeadlineCases.execute(ctx, { noticeId });
	}
}
