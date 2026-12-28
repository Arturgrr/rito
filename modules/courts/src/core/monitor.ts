import { type SyncStatus, syncFailing, syncRecovered } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	assertHuman,
	type JobQueue,
	type Logger,
	notFound,
	type RequestContext,
	systemContext,
} from "@rito/module-kit";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
	type AutomaticSource,
	automaticSource,
	datajudSnapshots,
	sourceAlerts,
	syncCursors,
	syncProblems,
} from "../persistence/schema.ts";
import type { Clock } from "./clock.ts";
import type { CourtSecrecy } from "./court-secrecy.ts";
import type { SyncCursors } from "./sync-cursors.ts";
import {
	type Cursor,
	type Problem,
	type SourceStatus,
	sourceStatus,
	targetStatus,
} from "./sync-status.ts";

export const jobNames = {
	schedule: "schedule-sync",
	djen: "sync-djen-target",
	datajud: "sync-datajud-target",
	watchdog: "sync-watchdog",
} as const;

export const DATAJUD_OFF =
	"DataJud desligado: falta DATAJUD_API_KEY no servidor. As publicações do DJEN não dependem dele.";

/** Última consulta do processo ao DataJud. */
export const datajudSnapshotReader =
	(db: ModuleDb) => async (ctx: RequestContext, proceedingId: string) => {
		assertHuman(ctx, "datajud_snapshot.read");
		const [row] = await db.run(ctx, ({ tx }) =>
			tx
				.select()
				.from(datajudSnapshots)
				.where(eq(datajudSnapshots.proceedingId, proceedingId)),
		);
		return row ?? null;
	};
export type DatajudSnapshotReader = ReturnType<typeof datajudSnapshotReader>;

export type Monitor = ReturnType<typeof createMonitor>;

export function createMonitor(input: {
	db: ModuleDb;
	cursors: SyncCursors;
	secrecy: CourtSecrecy;
	jobs: JobQueue;
	clock: Clock;
	logger: Logger;
	datajudEnabled: boolean;
}) {
	const { db, cursors, secrecy, jobs, clock, logger, datajudEnabled } = input;

	/** Calculada na hora pelo relógio: mostra atraso mesmo se todas as rotinas pararam. */
	async function overview(tenantId: string) {
		const ctx = systemContext(tenantId, "courts.status");
		const expected = await cursors.expectedTargets(tenantId);
		if (expected.error) {
			logger.error({ err: expected.error }, "could not list court targets");
		}
		const stored = await db.run(ctx, async ({ tx }) => ({
			cursors: await tx
				.select()
				.from(syncCursors)
				.where(eq(syncCursors.active, true)),
			problems: await tx
				.select()
				.from(syncProblems)
				.where(isNull(syncProblems.resolvedAt))
				.orderBy(desc(syncProblems.foundAt)),
			snapshots: await tx.select().from(datajudSnapshots),
		}));
		const now = clock.now();
		const keys = new Set(
			stored.cursors.map((row) => `${row.source} ${row.targetKey}`),
		);
		const sources = automaticSource.map((source) =>
			sourceStatus(
				{
					source,
					disabled:
						source === "datajud" && !datajudEnabled ? DATAJUD_OFF : null,
					cursors: stored.cursors.filter((row) => row.source === source),
					missingTargets: expected.targets.filter(
						(target) =>
							target.source === source &&
							!keys.has(`${target.source} ${target.targetKey}`),
					).length,
					problems: stored.problems.filter((row) => row.source === source),
					snapshots: stored.snapshots,
				},
				now,
			),
		);
		return { sources, cursors: stored.cursors, problems: stored.problems, now };
	}

	/** Avisa uma vez quando a fonte passa da tolerância, e uma vez quando ela volta. */
	async function updateAlert(ctx: RequestContext, status: SourceStatus) {
		await db.run(ctx, async ({ tx, publish }) => {
			if (status.alarming && status.since) {
				const [opened] = await tx
					.insert(sourceAlerts)
					.values({
						tenantId: ctx.tenantId,
						source: status.source,
						since: status.since,
					})
					.onConflictDoNothing()
					.returning();
				if (!opened) return;
				await publish(syncFailing, {
					source: status.source,
					since: status.since.toISOString(),
					detail: status.detail ?? "Consulta sem sucesso.",
				});
				return;
			}
			if (!status.settled) return;
			const [closed] = await tx
				.delete(sourceAlerts)
				.where(eq(sourceAlerts.source, status.source))
				.returning();
			if (closed) await publish(syncRecovered, { source: status.source });
		});
	}

	return {
		/** Atualiza os alvos e põe na fila o que está na hora. */
		async schedule(ctx: RequestContext, force: boolean): Promise<void> {
			const expected = await cursors.reconcile(ctx);
			await secrecy.reportPending(ctx);
			for (const cursor of await cursors.due(ctx, force)) {
				await jobs.enqueue(
					ctx,
					jobNames[cursor.source],
					{ cursorId: cursor.id, force },
					{ singletonKey: cursor.id },
				);
			}
			// O que deu para listar já está na fila; o erro sobe para a rotina tentar de novo.
			if (expected.error) throw expected.error;
		},

		/** Roda separado das consultas: percebe atraso mesmo se elas nunca mais rodarem. */
		async watch(ctx: RequestContext): Promise<void> {
			const expected = await cursors.reconcile(ctx);
			const { sources } = await overview(ctx.tenantId);
			for (const status of sources) await updateAlert(ctx, status);
			await cursors.pruneRuns(ctx);
			if (expected.error) throw expected.error;
		},

		async status(ctx: RequestContext): Promise<SyncStatus[]> {
			const { sources } = await overview(ctx.tenantId);
			return sources.map(({ source, status, lastSuccessAt, detail }) => ({
				source,
				status,
				lastSuccessAt,
				detail,
			}));
		},

		async details(ctx: RequestContext): Promise<{
			sources: SourceStatus[];
			targets: (Cursor & { status: SyncStatus["status"] })[];
			problems: Problem[];
		}> {
			assertHuman(ctx, "sync.details");
			const {
				sources,
				cursors: rows,
				problems,
				now,
			} = await overview(ctx.tenantId);
			return {
				sources,
				targets: rows.map((row) => ({
					...row,
					status: targetStatus(row, now).status,
				})),
				problems,
			};
		},

		async requestSync(ctx: RequestContext): Promise<void> {
			assertHuman(ctx, "sync.request");
			await jobs.enqueue(
				ctx,
				jobNames.schedule,
				{ force: true },
				{ singletonKey: "manual" },
			);
		},

		async resolveProblem(ctx: RequestContext, id: string): Promise<void> {
			assertHuman(ctx, "sync_problem.resolve");
			const { userId } = ctx.actor;
			await db.run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.update(syncProblems)
					.set({ resolvedAt: clock.now(), resolvedBy: userId })
					.where(and(eq(syncProblems.id, id), isNull(syncProblems.resolvedAt)))
					.returning();
				if (!row) throw notFound("Registro pendente");
				await audit({
					action: "sync_problem.resolved",
					entityType: "sync_problem",
					entityId: id,
					summary: `Registro ilegível do tribunal (${sourceLabel(row.source)}) foi conferido por uma pessoa.`,
				});
			});
		},
	};
}

const sourceLabel = (source: AutomaticSource) =>
	source === "djen" ? "DJEN" : "DataJud";
