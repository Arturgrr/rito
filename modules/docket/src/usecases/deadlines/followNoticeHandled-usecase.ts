import type { noticeHandled } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { EventEnvelope, Logger, RequestContext } from "@rito/module-kit";
import type { z } from "zod";
import { NoticeStateRepository } from "../../repositories/notice-state-repository.ts";
import type { DismissHandledDeadlinesUseCase } from "./dismissHandledDeadlines-usecase.ts";

interface Deps {
	db: ModuleDb;
	logger: Logger;
	dismissHandledDeadlines: DismissHandledDeadlinesUseCase;
}

/** Uma pessoa marcou a publicação como tratada. */
export class FollowNoticeHandledUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventEnvelope<z.output<(typeof noticeHandled)["schema"]>>,
	): Promise<void> {
		const { actor } = event;
		if (actor.kind !== "user") {
			this.#deps.logger.warn(
				{ eventId: event.id },
				"notice handled by non-person",
			);
			return;
		}
		const { noticeId, dismiss } = event.payload;
		const at = new Date(event.occurredAt);
		// Só guarda a decisão: a proposta pode ainda não ter chegado.
		await this.#deps.db.runOnce(
			ctx,
			event,
			"follow-notice-handled",
			async ({ tx }) => {
				const notices = new NoticeStateRepository(tx);
				const state = await notices.lock({ tenantId: ctx.tenantId, noticeId });
				if (state.handledAt && state.handledAt > at) return;
				await notices.update(state.id, {
					handledAt: at,
					handledBy: actor,
					handledDismiss: dismiss,
				});
			},
		);
		await this.#deps.dismissHandledDeadlines.execute(ctx, noticeId);
	}
}
