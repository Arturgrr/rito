import {
	type CasesApi,
	noticeChanged,
	noticeReceived,
	proceedingRegistered,
} from "@rito/contracts";
import type { ModuleDb, Transaction } from "@rito/db";
import {
	type Logger,
	type RequestContext,
	type Subscription,
	subscribe,
} from "@rito/module-kit";
import { and, asc, eq, sql } from "drizzle-orm";
import { deadlineHistory, deadlines } from "../persistence/schema.ts";
import { loadClosures } from "./closure-service.ts";
import { moveTasks, publishChange } from "./deadline-service.ts";
import {
	applyNoticeChange,
	insertProposal,
	lockNotice,
} from "./notice-changes.ts";
import { type NoticeInput, proposalsFor } from "./notice-proposals.ts";

export function noticeSubscriptions(input: {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}): Subscription[] {
	const { db, cases, logger } = input;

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
			return { caseId: notice.caseId, criminal: false, failed: true };
		}
	}

	async function propose(
		tx: Transaction,
		notice: NoticeInput,
		found: { criminal: boolean; failed: boolean },
	) {
		const proposals = proposalsFor(notice, {
			criminalCase: found.criminal,
			closures: await loadClosures(tx, notice.courtCode),
		});
		if (!found.failed) return proposals;
		return proposals.map((proposal) => ({
			...proposal,
			warnings: [
				...proposal.warnings,
				"Não consegui consultar o caso deste processo. Confira se é matéria penal, em que o prazo corre em dias corridos e vence antes.",
			],
		}));
	}

	return [
		subscribe(noticeReceived, "propose-deadlines", async (ctx, event) => {
			const notice = event.payload;
			const found = await findCase(ctx, notice);
			await db.runOnce(ctx, event, "propose-deadlines", async (uow) => {
				// A mesma publicação em outro evento não pode duplicar nem mexer no que já foi decidido.
				if ((await lockNotice(uow, notice.noticeId)).length > 0) return;
				for (const proposal of await propose(uow.tx, notice, found)) {
					await insertProposal(ctx, uow, notice, {
						proposal,
						caseId: found.caseId,
						changedAt: null,
					});
				}
			});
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
		}),

		// Liga a publicação que chegou antes do cadastro do processo, e acompanha o processo que uma pessoa
		// mudou de caso. Também é o que esconde do agente o prazo de um processo que se descobre sigiloso.
		subscribe(proceedingRegistered, "link-proceeding", async (ctx, event) => {
			const { cnjNumber } = event.payload;
			// Pergunta o caso de agora: dois eventos fora de ordem não podem devolver o prazo ao caso antigo.
			const current = await cases.findProceedingByCnj(ctx, cnjNumber);
			const caseId = current?.caseId ?? event.payload.caseId;
			await db.runOnce(ctx, event, "link-proceeding", async (uow) => {
				const { tx } = uow;
				const rows = await tx
					.select()
					.from(deadlines)
					.where(
						and(
							eq(deadlines.cnjNumber, cnjNumber),
							eq(deadlines.caseSetByPerson, false),
							sql`${deadlines.caseId} is distinct from ${caseId}`,
						),
					)
					.orderBy(asc(deadlines.id))
					.for("update");
				for (const row of rows) {
					const [linked] = await tx
						.update(deadlines)
						.set({ caseId, version: row.version + 1 })
						.where(eq(deadlines.id, row.id))
						.returning();
					if (!linked) throw new Error("deadline link failed");
					await moveTasks(tx, row, caseId);
					await tx.insert(deadlineHistory).values({
						tenantId: ctx.tenantId,
						deadlineId: row.id,
						action: "case_linked",
						actorKind: "system",
						changes: { caseId: { from: row.caseId, to: caseId } },
					});
					if (row.status === "proposed" || row.status === "open") {
						await publishChange(uow, row, linked);
					}
				}
			});
		}),
	];
}
