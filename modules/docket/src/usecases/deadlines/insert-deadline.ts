import {
	type CasesApi,
	deadlineConfirmed,
	deadlineProposed,
} from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	actorUserId,
	type Logger,
	type RequestContext,
} from "@rito/module-kit";
import { DeadlineHistoryRepository } from "../../repositories/deadline-history-repository.ts";
import { DeadlineRepository } from "../../repositories/deadline-repository.ts";
import { NoticeStateRepository } from "../../repositories/notice-state-repository.ts";
import { type DateChoice, resolveDate } from "./date-choice.ts";
import { eventOf } from "./deadline-changes.ts";
import { type DeadlineView, toOwnDeadlineView } from "./deadline-views.ts";
import { formatDate, nameOf } from "./text.ts";

export interface DeadlineInput extends DateChoice {
	title: string;
	notes: string | null;
	caseId: string | null;
	/** Publicação que a pessoa estava lendo. */
	noticeId?: string | null | undefined;
}

/** O de uma pessoa (`manual`) já nasce confirmado; o do agente espera uma pessoa. */
export async function insertDeadline(
	deps: { db: ModuleDb; cases: CasesApi; logger: Logger },
	ctx: RequestContext,
	data: DeadlineInput,
	origin: "manual" | "agent",
): Promise<DeadlineView> {
	const { db, cases } = deps;
	if (data.caseId) await cases.require(ctx, data.caseId);
	const { dueOn, calculation } = await resolveDate(db, ctx, data);
	const noticeId = data.noticeId ?? null;
	const human = origin === "manual";
	const userId = actorUserId(ctx);
	const row = await db.run(ctx, async ({ tx, publish, audit }) => {
		const deadlines = new DeadlineRepository(tx);
		const state = noticeId
			? await new NoticeStateRepository(tx).lock({
					tenantId: ctx.tenantId,
					noticeId,
				})
			: null;
		// O prazo segue o caso da publicação, a não ser que a pessoa escolha outro.
		const sibling = noticeId
			? await deadlines.findProposedFromNotice(noticeId)
			: undefined;
		const siblingCase = sibling?.caseId ?? null;
		const created = await deadlines.create({
			tenantId: ctx.tenantId,
			title: data.title,
			titleSetByPerson: human,
			notes: human ? data.notes : null,
			// O que o agente escreve é justificativa, não anotação de uma pessoa.
			excerpt: human ? null : data.notes,
			status: human ? "open" : "proposed",
			dueOn,
			computedDueOn: calculation?.result.dueOn ?? null,
			calculation,
			warnings: human
				? []
				: [
						"Proposto por um agente de IA. Confira a publicação e a conta antes de confirmar.",
					],
			caseId: data.caseId ?? siblingCase,
			caseSetByPerson:
				human && data.caseId !== null && data.caseId !== siblingCase,
			cnjNumber: sibling?.cnjNumber ?? null,
			courtCode: sibling?.courtCode ?? null,
			noticeId,
			// Sem notícia da publicação ainda, trata como secreta até saber.
			secret: state !== null && state.secret !== false,
			createdByKind: ctx.actor.kind,
			createdByUserId: userId,
			confirmedAt: human ? new Date() : null,
			confirmedByUserId: human ? userId : null,
		});
		await new DeadlineHistoryRepository(tx).add({
			tenantId: ctx.tenantId,
			deadlineId: created.id,
			action: human ? "created" : "proposed",
			actorKind: ctx.actor.kind,
			actorUserId: userId,
			changes: { dueOn: { from: null, to: dueOn } },
		});
		await publish(
			human ? deadlineConfirmed : deadlineProposed,
			eventOf(created),
		);
		await audit({
			action: human ? "deadline.created" : "deadline.proposed",
			entityType: "deadline",
			entityId: created.id,
			summary: human
				? `Prazo criado para ${formatDate(dueOn)}: ${nameOf(created)}.`
				: `Agente de IA propôs prazo para ${formatDate(dueOn)}: ${nameOf(created)}.`,
		});
		return created;
	});
	return toOwnDeadlineView(deps, ctx, row);
}
