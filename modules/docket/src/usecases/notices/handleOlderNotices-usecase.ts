import { noticeHandled } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	type CivilDate,
	type RequestContext,
	today,
} from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import {
	type NoticeDismiss,
	NoticeRepository,
} from "../../repositories/notice-repository.ts";
import { assertOld, fingerprintOf } from "./notice-rules.ts";

const BATCH = 500;

/**
 * Primeiro dia de uso: a pessoa já cuidou das publicações antigas antes de ter o Rito. Ou marca exatamente
 * as que ela conferiu, na versão que ela conferiu, ou não marca nenhuma.
 */
export class HandleOlderNoticesUseCase {
	readonly #db: ModuleDb;
	readonly #clock: Clock;

	constructor(deps: { db: ModuleDb; clock: Clock }) {
		this.#db = deps.db;
		this.#clock = deps.clock;
	}

	async execute(
		ctx: RequestContext,
		data: {
			availableThrough: CivilDate;
			/** Da conferência (`previewOlderNotices`). */
			fingerprint: string;
			dismiss: NoticeDismiss;
		},
	): Promise<{ handled: number }> {
		assertHuman(ctx, "notice.handle_older");
		const { userId } = ctx.actor;
		const { availableThrough, fingerprint, dismiss } = data;
		assertOld(availableThrough, today(this.#clock.now()));
		const until = availableThrough.split("-").reverse().join("/");
		const note = `Marcada junto com as publicações até ${until}.`;
		return this.#db.run(ctx, async ({ tx, publish, audit }) => {
			const notices = new NoticeRepository(tx);
			const rows = await notices.listUnhandledThrough(availableThrough, {
				lock: true,
			});
			if (fingerprintOf(rows) !== fingerprint) {
				throw new AppError(
					"conflict",
					"As publicações mudaram desde que você conferiu. Veja de novo antes de marcar.",
				);
			}
			for (let at = 0; at < rows.length; at += BATCH) {
				const ids = rows.slice(at, at + BATCH).map(({ id }) => id);
				await notices.markAllHandled(ids, {
					at: this.#clock.now(),
					userId,
					note,
				});
				await notices.addHistory(
					...ids.map((noticeId) => ({
						tenantId: ctx.tenantId,
						noticeId,
						action: "handled" as const,
						userId,
						note,
						dismiss,
					})),
				);
			}
			for (const { id } of rows) {
				await publish(noticeHandled, { noticeId: id, dismiss });
			}
			if (rows.length > 0) {
				await audit({
					action: "notice.older_handled",
					entityType: "notice",
					entityId: null,
					summary: `${rows.length} publicação(ões) disponibilizada(s) até ${until} foram marcadas como tratadas de uma vez.`,
				});
			}
			return { handled: rows.length };
		});
	}
}
