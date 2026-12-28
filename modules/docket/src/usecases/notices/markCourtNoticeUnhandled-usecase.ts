import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { NoticeRepository } from "../../repositories/notice-repository.ts";
import { requireNotice } from "./notice-rules.ts";
import { nameOf } from "./notice-views.ts";

export class MarkCourtNoticeUnhandledUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		note: string | null,
	): Promise<void> {
		assertHuman(ctx, "notice.unhandle");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const notices = new NoticeRepository(tx);
			const row = await notices.markUnhandled(id);
			if (!row) {
				await requireNotice(notices, id);
				throw new AppError(
					"conflict",
					"Esta publicação já está como não tratada.",
				);
			}
			await notices.addHistory({
				tenantId: ctx.tenantId,
				noticeId: id,
				action: "unhandled",
				userId,
				note,
			});
			await audit({
				action: "notice.unhandled",
				entityType: "notice",
				entityId: id,
				summary: `${nameOf(row)} voltou para não tratada.`,
			});
		});
	}
}
