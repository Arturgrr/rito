import type { ModuleDb } from "@rito/db";
import {
	assertHuman,
	assertRole,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { CourtClosureRepository } from "../../repositories/court-closure-repository.ts";
import { DeadlineHistoryRepository } from "../../repositories/deadline-history-repository.ts";
import { DeadlineRepository } from "../../repositories/deadline-repository.ts";
import { publishChange } from "../deadlines/deadline-changes.ts";
import { earlierNow } from "../deadlines/notice-reading/notice-term.ts";
import { formatDate, withoutDateWarnings } from "../deadlines/text.ts";

/** Quem contou com o feriado pode vencer antes: avisa em cada prazo em aberto, sem mudar a data. */
export class DeleteCourtClosureUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "court_closure.delete");
		assertRole(ctx, ["owner", "admin"]);
		const { userId } = ctx.actor;
		return this.#db.run(ctx, async (uow) => {
			const { tx, audit } = uow;
			const closures = new CourtClosureRepository(tx);
			const deadlines = new DeadlineRepository(tx);
			const history = new DeadlineHistoryRepository(tx);
			const removed = await closures.remove(id);
			if (!removed) throw notFound("Feriado");
			const remaining = await closures.listForCalculation(removed.courtCode);
			const affected: string[] = [];
			for (const row of await deadlines.lockPendingCalculated()) {
				if (row.calculation?.input.courtCode !== removed.courtCode) continue;
				const earlier = earlierNow(row, remaining);
				if (!earlier) continue;
				const { calculation, dueOn } = earlier;
				affected.push(row.id);
				const updated = await deadlines.update(row.id, {
					version: row.version + 1,
					calculation,
					dateSettled: false,
					warnings: [
						`O feriado "${removed.reason}" foi apagado do Rito. Sem ele, este prazo ${dueOn === calculation.result.dueOn ? "vence" : "pode vencer"} em ${formatDate(dueOn)}. Confira e altere a data.`,
						...withoutDateWarnings(row.warnings),
					],
				});
				await publishChange(uow, row, updated);
				await history.add({
					tenantId: ctx.tenantId,
					deadlineId: row.id,
					action: "closure_removed",
					actorKind: "user",
					actorUserId: userId,
					changes: {},
					reason: removed.reason,
				});
			}
			await audit({
				action: "court_closure.deleted",
				entityType: "court_closure",
				entityId: id,
				summary: `Feriado ou suspensão no ${removed.courtCode} de ${formatDate(removed.startsOn)} apagado. ${affected.length} prazo(s) em aberto para conferir.`,
			});
			return { affectedDeadlineIds: affected };
		});
	}
}
