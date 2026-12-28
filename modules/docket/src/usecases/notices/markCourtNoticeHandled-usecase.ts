import { noticeHandled } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import {
	type NoticeDismiss,
	NoticeRepository,
} from "../../repositories/notice-repository.ts";
import { requireNotice } from "./notice-rules.ts";
import { nameOf } from "./notice-views.ts";

export class MarkCourtNoticeHandledUseCase {
	readonly #db: ModuleDb;
	readonly #clock: Clock;

	constructor(deps: { db: ModuleDb; clock: Clock }) {
		this.#db = deps.db;
		this.#clock = deps.clock;
	}

	/** `version` é a que a pessoa leu: se o tribunal mudou nesse meio-tempo, ela precisa ler de novo. */
	async execute(
		ctx: RequestContext,
		id: string,
		data: { version: number; note: string | null; dismiss: NoticeDismiss },
	): Promise<void> {
		assertHuman(ctx, "notice.handle");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, async ({ tx, publish, audit }) => {
			const notices = new NoticeRepository(tx);
			const row = await notices.markHandled(id, data.version, {
				at: this.#clock.now(),
				userId,
				note: data.note,
			});
			if (!row) {
				const current = await requireNotice(notices, id);
				throw new AppError(
					"conflict",
					current.handledAt
						? "Esta publicação já foi marcada como tratada."
						: "O tribunal alterou esta publicação. Leia de novo antes de marcar.",
				);
			}
			await notices.addHistory({
				tenantId: ctx.tenantId,
				noticeId: id,
				action: "handled",
				userId,
				note: data.note,
				dismiss: data.dismiss,
			});
			await publish(noticeHandled, { noticeId: id, dismiss: data.dismiss });
			await audit({
				action: "notice.handled",
				entityType: "notice",
				entityId: id,
				summary: `${nameOf(row)} foi marcada como tratada.`,
			});
		});
	}
}
