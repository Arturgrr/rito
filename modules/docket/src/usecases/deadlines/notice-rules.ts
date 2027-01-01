import {
	type CasesApi,
	deadlineProposed,
	type noticeReceived,
} from "@rito/contracts";
import type { Transaction, UnitOfWork } from "@rito/db";
import type { JobQueue, Logger, RequestContext } from "@rito/module-kit";
import type { z } from "zod";
import { CourtClosureRepository } from "../../repositories/court-closure-repository.ts";
import { DeadlineHistoryRepository } from "../../repositories/deadline-history-repository.ts";
import { DeadlineRepository } from "../../repositories/deadline-repository.ts";
import {
	type NoticeStateRecord,
	NoticeStateRepository,
} from "../../repositories/notice-state-repository.ts";
import { eventOf } from "./deadline-changes.ts";
import type { Proposal } from "./notice-reading/notice-proposals.ts";
import type { TermContext } from "./notice-reading/notice-term.ts";
import {
	RECHECK_CASES,
	type SyncDeadlineCasesUseCase,
} from "./syncDeadlineCases-usecase.ts";
import { nameOf } from "./text.ts";

/** Publicação como chega no evento. */
export type Notice = z.output<(typeof noticeReceived)["schema"]>;

/** Caso achado pelo número do processo. `failed`: o módulo de casos não respondeu. */
export interface NoticeCase {
	caseId: string | null;
	/** Nulo: não deu para saber. */
	criminal: boolean | null;
	failed: boolean;
}

/** O módulo de casos fora do ar não pode atrasar o prazo: segue sem o caso e avisa. */
export async function findNoticeCase(
	{ cases, logger }: { cases: CasesApi; logger: Logger },
	ctx: RequestContext,
	notice: Pick<Notice, "caseId" | "cnjNumber">,
): Promise<NoticeCase> {
	try {
		// O processo pode ter mudado de caso depois que a publicação saiu.
		const proceeding = notice.cnjNumber
			? await cases.findProceedingByCnj(ctx, notice.cnjNumber)
			: null;
		const caseId = proceeding?.caseId ?? notice.caseId;
		const [found] = caseId ? await cases.getByIds(ctx, [caseId]) : [];
		return { caseId, criminal: found?.area === "criminal", failed: false };
	} catch (error) {
		logger.error({ err: error }, "case lookup failed for notice");
		return { caseId: notice.caseId, criminal: null, failed: true };
	}
}

/**
 * Sem resposta do módulo de casos, vale a área usada da última vez para o mesmo processo. Sem isso, uma
 * retificação criaria uma segunda proposta para um prazo que a pessoa já confirmou.
 */
export async function termContextOf(
	tx: Transaction,
	notice: Pick<Notice, "noticeId" | "cnjNumber" | "courtCode">,
	found: Pick<NoticeCase, "criminal">,
): Promise<TermContext> {
	return {
		criminalCase:
			found.criminal ??
			(await new DeadlineRepository(tx).findLastKnownArea(notice)),
		closures: await new CourtClosureRepository(tx).listForCalculation(
			notice.courtCode,
		),
	};
}

/** Confere os casos depois de gravar, e também quando o evento é repetido. */
export async function recheckNotice(
	deps: { jobs: JobQueue; syncDeadlineCases: SyncDeadlineCasesUseCase },
	ctx: RequestContext,
	noticeId: string,
	found: Pick<NoticeCase, "failed">,
): Promise<void> {
	if (found.failed) {
		await deps.jobs.enqueue(
			ctx,
			RECHECK_CASES,
			{},
			{ startAfterSeconds: 60, singletonKey: "cases-unavailable" },
		);
		return;
	}
	await deps.syncDeadlineCases.execute(ctx, { noticeId });
}

/** Leva o sigilo para os prazos da publicação. Só fecha: evento atrasado não reabre o que era secreto. */
export async function markSecret(
	tx: Transaction,
	state: NoticeStateRecord,
	fromCourt: boolean,
): Promise<boolean> {
	const secret = fromCourt || state.secret === true;
	if (secret !== state.secret) {
		await new NoticeStateRepository(tx).update(state.id, { secret });
		await new DeadlineRepository(tx).setSecretByNotice(state.noticeId, secret);
	}
	return secret;
}

export async function insertProposal(
	ctx: RequestContext,
	{ tx, publish, audit }: UnitOfWork,
	notice: Notice,
	input: { proposal: Proposal; caseId: string | null; secret: boolean },
): Promise<void> {
	const { proposal, caseId, secret } = input;
	const row = await new DeadlineRepository(tx).create({
		...proposal,
		tenantId: ctx.tenantId,
		status: "proposed",
		computedDueOn: proposal.dueOn,
		caseId,
		cnjNumber: notice.cnjNumber,
		courtCode: notice.courtCode,
		noticeId: notice.noticeId,
		noticeAvailableOn: notice.availableOn,
		secret,
		republicationOf: notice.republicationOf,
		createdByKind: "system",
	});
	await new DeadlineHistoryRepository(tx).add({
		tenantId: ctx.tenantId,
		deadlineId: row.id,
		action: "proposed",
		actorKind: "system",
		changes: { dueOn: { from: null, to: row.dueOn } },
	});
	await publish(deadlineProposed, eventOf(row));
	await audit({
		action: "deadline.proposed",
		entityType: "deadline",
		entityId: row.id,
		summary: `Prazo proposto a partir de uma publicação: ${nameOf(row)}.`,
	});
}
