import {
	type CasesApi,
	noticeChanged,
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
import { eq } from "drizzle-orm";
import { deadlines } from "../persistence/schema.ts";
import { RECHECK_CASES, type SyncCases } from "./case-sync.ts";
import { loadClosures } from "./closure-store.ts";
import {
	applyNoticeChange,
	insertProposal,
	lockNotice,
	updateNotice,
} from "./notice-changes.ts";
import { type NoticeInput, proposalsFor } from "./notice-proposals.ts";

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

	const propose = async (
		tx: Transaction,
		notice: NoticeInput,
		found: { criminal: boolean | null },
	) =>
		proposalsFor(notice, {
			criminalCase: found.criminal,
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
			await db.runOnce(ctx, event, "propose-deadlines", async (uow) => {
				// A mesma publicação em outro evento não pode duplicar nem mexer no que já foi decidido.
				const state = await lockNotice(ctx, uow, notice.noticeId);
				if (state.proposedAt) return;
				await updateNotice(uow, state, { proposedAt: new Date() });
				for (const proposal of await propose(uow.tx, notice, found)) {
					await insertProposal(ctx, uow, notice, {
						proposal,
						caseId: state.linkedAt ? state.linkedCaseId : found.caseId,
					});
				}
			});
			await recheck(ctx, notice.noticeId, found);
		}),

		subscribe(noticeChanged, "apply-notice-change", async (ctx, event) => {
			const { change, reason, ...notice } = event.payload;
			const found = await findCase(ctx, notice);
			await db.runOnce(ctx, event, "apply-notice-change", async (uow) =>
				applyNoticeChange(ctx, uow, notice, {
					change,
					reason,
					changedAt: new Date(event.occurredAt),
					proposals: await propose(uow.tx, notice, found),
					found,
				}),
			);
			await recheck(ctx, notice.noticeId, found);
		}),

		// Liga a publicação que chegou antes do cadastro do processo, e acompanha o processo que uma pessoa
		// mudou de caso. Também é o que esconde do agente o prazo de um processo que se descobre sigiloso.
		// Sem `runOnce`: `syncCases` pergunta o caso de agora, então repetir ou trocar a ordem dá no mesmo.
		subscribe(proceedingRegistered, "link-proceeding", (ctx, event) =>
			syncCases(ctx, eq(deadlines.cnjNumber, event.payload.cnjNumber)),
		),

		subscribe(noticeLinked, "follow-notice-link", async (ctx, event) => {
			const { noticeId, caseId } = event.payload;
			// Escolha de uma pessoa vale mais que o número do processo; a automática é só o processo mesmo.
			if (event.actor.kind === "user") {
				const linkedAt = new Date(event.occurredAt);
				await db.runOnce(ctx, event, "follow-notice-link", async (uow) => {
					const state = await lockNotice(ctx, uow, noticeId);
					if (state.linkedAt && state.linkedAt > linkedAt) return;
					await updateNotice(uow, state, { linkedAt, linkedCaseId: caseId });
				});
			}
			await syncCases(ctx, eq(deadlines.noticeId, noticeId), { caseId });
		}),
	];
}
