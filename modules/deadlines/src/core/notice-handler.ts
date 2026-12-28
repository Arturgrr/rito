import {
	type CasesApi,
	deadlineProposed,
	noticeReceived,
	proceedingRegistered,
} from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	type Logger,
	type RequestContext,
	type Subscription,
	subscribe,
} from "@rito/module-kit";
import { and, eq, isNull, sql } from "drizzle-orm";
import { deadlineHistory, deadlines } from "../persistence/schema.ts";
import { loadClosures } from "./closure-service.ts";
import { eventOf } from "./deadline-service.ts";
import { proposalsFor } from "./notice-proposals.ts";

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
			const caseId =
				notice.caseId ??
				(notice.cnjNumber
					? ((await cases.findProceedingByCnj(ctx, notice.cnjNumber))?.caseId ??
						null)
					: null);
			const [found] = caseId ? await cases.getByIds(ctx, [caseId]) : [];
			return { caseId, criminal: found?.area === "criminal", failed: false };
		} catch (error) {
			logger.error({ err: error }, "case lookup failed for notice");
			return { caseId: notice.caseId, criminal: false, failed: true };
		}
	}

	return [
		subscribe(noticeReceived, "propose-deadlines", async (ctx, event) => {
			const notice = event.payload;
			const found = await findCase(ctx, notice);
			await db.runOnce(
				ctx,
				event,
				"propose-deadlines",
				async ({ tx, publish, audit }) => {
					// A mesma publicação em outro evento não pode duplicar nem mexer no que já foi decidido.
					await tx.execute(
						sql`select pg_advisory_xact_lock(hashtextextended(${notice.noticeId}, 0))`,
					);
					const existing = await tx
						.select({ id: deadlines.id })
						.from(deadlines)
						.where(eq(deadlines.noticeId, notice.noticeId))
						.limit(1);
					if (existing.length > 0) return;

					const proposals = proposalsFor(notice, {
						criminalCase: found.criminal,
						closures: await loadClosures(tx, notice.courtCode),
					});
					const extra = found.failed
						? [
								"Não consegui consultar o caso deste processo. Confira se é matéria penal, em que o prazo corre em dias corridos e vence antes.",
							]
						: [];
					for (const proposal of proposals) {
						const [row] = await tx
							.insert(deadlines)
							.values({
								tenantId: ctx.tenantId,
								title: proposal.title,
								status: "proposed",
								dueOn: proposal.dueOn,
								computedDueOn: proposal.dueOn,
								calculation: proposal.calculation,
								warnings: [...proposal.warnings, ...extra],
								excerpt: proposal.excerpt,
								caseId: found.caseId,
								cnjNumber: notice.cnjNumber,
								noticeId: notice.noticeId,
								republicationOf: notice.republicationOf,
								createdByKind: "system",
							})
							.returning();
						if (!row) throw new Error("deadline insert failed");
						await tx.insert(deadlineHistory).values({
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
							summary: "Prazo proposto a partir de uma publicação.",
						});
					}
				},
			);
		}),

		// Liga a publicação que chegou antes do cadastro do processo. Também é o que esconde do agente o
		// prazo de um processo que se descobre sigiloso.
		subscribe(proceedingRegistered, "link-proceeding", async (ctx, event) => {
			const { cnjNumber, caseId } = event.payload;
			await db.runOnce(ctx, event, "link-proceeding", async ({ tx }) => {
				const linked = await tx
					.update(deadlines)
					.set({ caseId, version: sql`${deadlines.version} + 1` })
					.where(
						and(eq(deadlines.cnjNumber, cnjNumber), isNull(deadlines.caseId)),
					)
					.returning({ id: deadlines.id });
				if (linked.length === 0) return;
				await tx.insert(deadlineHistory).values(
					linked.map(({ id }) => ({
						tenantId: ctx.tenantId,
						deadlineId: id,
						action: "case_linked" as const,
						actorKind: "system" as const,
						changes: { caseId: { from: null, to: caseId } },
					})),
				);
			});
		}),
	];
}
