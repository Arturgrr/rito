import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { DeadlineHistoryRepository } from "../../repositories/deadline-history-repository.ts";
import { DeadlineRepository } from "../../repositories/deadline-repository.ts";
import { NoticeStateRepository } from "../../repositories/notice-state-repository.ts";
import { changesBetween, publishChange } from "./deadline-changes.ts";
import { nameOf } from "./text.ts";

const REASON = "Publicação marcada como tratada";

/**
 * Dispensa, em nome de quem marcou a publicação como tratada, o que essa pessoa mandou dispensar. Roda depois
 * do evento dela e depois de cada evento que cria proposta, então a ordem de chegada não importa. Repetir não
 * faz mal. Prazo confirmado nunca entra.
 */
export class DismissHandledDeadlinesUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, noticeId: string): Promise<void> {
		const notice = { tenantId: ctx.tenantId, noticeId };
		const known = await this.#db.run(ctx, ({ tx }) =>
			new NoticeStateRepository(tx).lock(notice),
		);
		if (!known.handledBy) return;
		const person: RequestContext = { ...ctx, actor: known.handledBy };
		assertHuman(person, "deadline.dismiss");
		const { userId } = person.actor;

		await this.#db.run(person, async (uow) => {
			const { tx, audit } = uow;
			const deadlines = new DeadlineRepository(tx);
			const history = new DeadlineHistoryRepository(tx);
			const state = await new NoticeStateRepository(tx).lock(notice);
			const { handledAt, handledBy, handledDismiss } = state;
			if (!handledAt || handledDismiss === "nothing") return;
			// Outra pessoa marcou neste instante: o evento dela cuida disso.
			if (handledBy?.userId !== userId) return;
			// O tribunal mexeu depois: a pessoa não viu o que está aqui agora.
			if (state.changedAt && state.changedAt > handledAt) return;
			const rows = await deadlines.lockProposedByNotice(noticeId, {
				onlyReadings: handledDismiss === "readings",
			});
			if (rows.length === 0) return;
			// Proposta que alguém editou ou reabriu depois dessa decisão fica.
			const kept = await history.findTouchedByPersonAfter(
				rows.map((row) => row.id),
				handledAt,
			);
			for (const row of rows) {
				if (kept.has(row.id)) continue;
				const updated = await deadlines.update(row.id, {
					status: "dismissed",
					closedAt: new Date(),
					closedByUserId: userId,
					closingNote: REASON,
					version: row.version + 1,
				});
				await history.add({
					tenantId: person.tenantId,
					deadlineId: row.id,
					action: "dismissed",
					actorKind: "user",
					actorUserId: userId,
					changes: changesBetween(row, updated),
					reason: REASON,
				});
				await publishChange(uow, row, updated);
				await audit({
					action: "deadline.dismissed",
					entityType: "deadline",
					entityId: row.id,
					summary: `${REASON}. Prazo que ninguém tinha confirmado foi dispensado: ${nameOf(updated)}.`,
				});
			}
		});
	}
}
