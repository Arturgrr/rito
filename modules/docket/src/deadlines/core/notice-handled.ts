import type { noticeHandled } from "@rito/contracts";
import type { ModuleDb, UnitOfWork } from "@rito/db";
import { type Actor, assertHuman, type RequestContext } from "@rito/module-kit";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { z } from "zod";
import { deadlineHistory, deadlines } from "../../database/schema/index.ts";
import { changesBetween, publishChange } from "./deadline-changes.ts";
import { lockNotice, updateNotice } from "./notice-changes.ts";
import { nameOf } from "./text.ts";

type Handled = z.output<(typeof noticeHandled)["schema"]> & {
	at: Date;
	by: Extract<Actor, { kind: "user" }>;
};

const REASON = "Publicação marcada como tratada";

/** Só guarda a decisão: a proposta pode ainda não ter chegado. */
export async function recordHandled(
	ctx: RequestContext,
	uow: UnitOfWork,
	{ noticeId, dismiss, at, by }: Handled,
): Promise<void> {
	const state = await lockNotice(ctx, uow, noticeId);
	if (state.handledAt && state.handledAt > at) return;
	await updateNotice(uow, state, {
		handledAt: at,
		handledBy: by,
		handledDismiss: dismiss,
	});
}

/**
 * Dispensa, em nome de quem marcou a publicação como tratada, o que essa pessoa mandou dispensar. Roda depois
 * do evento dela e depois de cada evento que cria proposta, então a ordem de chegada não importa. Repetir não
 * faz mal. Prazo confirmado nunca entra.
 */
export async function dismissHandled(
	db: ModuleDb,
	ctx: RequestContext,
	noticeId: string,
): Promise<void> {
	const [known] = await db.run(ctx, async (uow) => [
		await lockNotice(ctx, uow, noticeId),
	]);
	if (!known?.handledBy) return;
	const person: RequestContext = { ...ctx, actor: known.handledBy };
	assertHuman(person, "deadline.dismiss");
	const { userId } = person.actor;

	await db.run(person, async (uow) => {
		const { tx, audit } = uow;
		const state = await lockNotice(person, uow, noticeId);
		const { handledAt, handledBy, handledDismiss } = state;
		if (!handledAt || handledDismiss === "nothing") return;
		// Outra pessoa marcou neste instante: o evento dela cuida disso.
		if (handledBy?.userId !== userId) return;
		// O tribunal mexeu depois: a pessoa não viu o que está aqui agora.
		if (state.changedAt && state.changedAt > handledAt) return;
		const rows = await tx
			.select()
			.from(deadlines)
			.where(
				and(
					eq(deadlines.noticeId, noticeId),
					eq(deadlines.status, "proposed"),
					handledDismiss === "readings"
						? eq(deadlines.needsReading, true)
						: undefined,
				),
			)
			.orderBy(asc(deadlines.id))
			.for("update");
		if (rows.length === 0) return;
		// Proposta que alguém editou ou reabriu depois dessa decisão fica.
		const touched = await tx
			.selectDistinct({ id: deadlineHistory.deadlineId })
			.from(deadlineHistory)
			.where(
				and(
					inArray(
						deadlineHistory.deadlineId,
						rows.map((row) => row.id),
					),
					eq(deadlineHistory.actorKind, "user"),
					gt(deadlineHistory.occurredAt, handledAt),
				),
			);
		const kept = new Set(touched.map(({ id }) => id));
		for (const row of rows) {
			if (kept.has(row.id)) continue;
			const [updated] = await tx
				.update(deadlines)
				.set({
					status: "dismissed",
					closedAt: new Date(),
					closedByUserId: userId,
					closingNote: REASON,
					version: row.version + 1,
				})
				.where(eq(deadlines.id, row.id))
				.returning();
			if (!updated) throw new Error("deadline dismiss failed");
			await tx.insert(deadlineHistory).values({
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
