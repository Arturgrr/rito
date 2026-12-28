import {
	type CasesApi,
	noticeChanged,
	noticeHandled,
	noticeLinked,
	noticeReceived,
	proceedingRegistered,
} from "@rito/contracts";
import type { ModuleDb, Transaction } from "@rito/db";
import {
	type JobQueue,
	type Logger,
	type RequestContext,
	type Subscription,
	subscribe,
} from "@rito/module-kit";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { deadlines } from "../../database/schema/index.ts";
import { RECHECK_CASES, type SyncCases } from "./case-sync.ts";
import { loadClosures } from "./closure-store.ts";
import {
	applyNoticeChange,
	insertProposal,
	lockNotice,
	markSecret,
	updateNotice,
} from "./notice-changes.ts";
import { dismissHandled, recordHandled } from "./notice-handled.ts";
import { readProposals } from "./notice-proposals.ts";

export function noticeSubscriptions(input: {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
	jobs: JobQueue;
	syncCases: SyncCases;
}): Subscription[] {
	const { db, cases, logger, jobs, syncCases } = input;

	/** O módulo de casos fora do ar não pode atrasar o prazo: segue sem o caso e avisa. */
	async function findCase(
		ctx: RequestContext,
		notice: { caseId: string | null; cnjNumber: string | null },
	) {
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

	const contextFor = async (
		tx: Transaction,
		notice: { noticeId: string; cnjNumber: string | null; courtCode: string },
		found: { criminal: boolean | null },
	) => ({
		criminalCase: found.criminal ?? (await lastKnownArea(tx, notice)),
		closures: await loadClosures(tx, notice.courtCode),
	});

	/** Roda depois de gravar, e também quando o evento é repetido. */
	async function recheck(
		ctx: RequestContext,
		noticeId: string,
		found: { failed: boolean },
	) {
		if (found.failed) {
			await jobs.enqueue(
				ctx,
				RECHECK_CASES,
				{},
				{ startAfterSeconds: 60, singletonKey: "cases-unavailable" },
			);
			return;
		}
		await syncCases(ctx, eq(deadlines.noticeId, noticeId));
	}

	return [
		subscribe(noticeReceived, "propose-deadlines", async (ctx, event) => {
			const notice = event.payload;
			const found = await findCase(ctx, notice);
			const proposals = readProposals(notice);
			await db.runOnce(ctx, event, "propose-deadlines", async (uow) => {
				// A mesma publicação em outro evento não pode duplicar nem mexer no que já foi decidido.
				const state = await lockNotice(ctx, uow, notice.noticeId);
				const secret = await markSecret(uow, state, notice.secret);
				if (state.proposedAt) return;
				await updateNotice(uow, state, { proposedAt: new Date() });
				const context = await contextFor(uow.tx, notice, found);
				for (const proposal of proposals(context)) {
					await insertProposal(ctx, uow, notice, {
						proposal,
						caseId: state.linkedByPerson ? state.linkedCaseId : found.caseId,
						secret,
					});
				}
			});
			await dismissHandled(db, ctx, notice.noticeId);
			await recheck(ctx, notice.noticeId, found);
		}),

		subscribe(noticeChanged, "apply-notice-change", async (ctx, event) => {
			const { change, reason, ...notice } = event.payload;
			const found = await findCase(ctx, notice);
			const proposals = readProposals(notice);
			await db.runOnce(ctx, event, "apply-notice-change", async (uow) =>
				applyNoticeChange(ctx, uow, notice, {
					change,
					reason,
					changedAt: new Date(event.occurredAt),
					proposals: proposals(await contextFor(uow.tx, notice, found)),
					found,
				}),
			);
			await dismissHandled(db, ctx, notice.noticeId);
			await recheck(ctx, notice.noticeId, found);
		}),

		subscribe(noticeHandled, "follow-notice-handled", async (ctx, event) => {
			const { actor } = event;
			if (actor.kind !== "user") {
				logger.warn({ eventId: event.id }, "notice handled by non-person");
				return;
			}
			await db.runOnce(ctx, event, "follow-notice-handled", (uow) =>
				recordHandled(ctx, uow, {
					...event.payload,
					at: new Date(event.occurredAt),
					by: actor,
				}),
			);
			await dismissHandled(db, ctx, event.payload.noticeId);
		}),

		// Liga a publicação que chegou antes do cadastro do processo, e acompanha o processo que uma pessoa
		// mudou de caso. Também é o que esconde do agente o prazo de um processo que se descobre sigiloso.
		// Sem `runOnce`: `syncCases` pergunta o caso de agora, então repetir ou trocar a ordem dá no mesmo.
		subscribe(proceedingRegistered, "link-proceeding", (ctx, event) =>
			syncCases(ctx, eq(deadlines.cnjNumber, event.payload.cnjNumber)),
		),

		subscribe(noticeLinked, "follow-notice-link", async (ctx, event) => {
			const { noticeId, caseId, chosenByPerson, secret } = event.payload;
			const linkedAt = new Date(event.occurredAt);
			await db.runOnce(ctx, event, "follow-notice-link", async (uow) => {
				const state = await lockNotice(ctx, uow, noticeId);
				await markSecret(uow, state, secret);
				if (state.linkedAt && state.linkedAt > linkedAt) return;
				// Ligação automática desfaz a escolha anterior: o tribunal trocou o número do processo.
				await updateNotice(uow, state, {
					linkedAt,
					linkedCaseId: caseId,
					linkedByPerson: chosenByPerson,
				});
			});
			await syncCases(ctx, eq(deadlines.noticeId, noticeId));
		}),
	];
}

/**
 * Sem resposta do módulo de casos, vale a área usada da última vez para o mesmo processo. Sem isso, uma
 * retificação criaria uma segunda proposta para um prazo que a pessoa já confirmou.
 */
async function lastKnownArea(
	tx: Transaction,
	notice: { noticeId: string; cnjNumber: string | null },
): Promise<boolean | null> {
	const [last] = await tx
		.select({
			criminal: sql<boolean>`(${deadlines.calculation} ->> 'criminalCase')::boolean`,
		})
		.from(deadlines)
		.where(
			and(
				eq(deadlines.noticeId, notice.noticeId),
				sql`${deadlines.cnjNumber} is not distinct from ${notice.cnjNumber}`,
				isNotNull(sql`${deadlines.calculation} ->> 'criminalCase'`),
			),
		)
		.orderBy(desc(deadlines.updatedAt))
		.limit(1);
	return last?.criminal ?? null;
}
