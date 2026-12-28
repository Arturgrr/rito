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
	type AlertCause,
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
	ALERT_AFTER_MS,
	type Coverage,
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
	"Consulta ao DataJud desligada neste servidor. As publicações vêm do DJEN e não dependem dele.";

/** Enquanto a falha durar, a pessoa é lembrada uma vez por dia. */
const REMINDER_MS = 24 * 3_600_000;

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
		// Se não deu para listar, vale o que a rotina já conhecia.
		const has = (kind: Cursor["targetKind"]) =>
			(expected.unknown.has(kind) ? stored.cursors : expected.targets).some(
				(target) => target.source === "djen" && target.targetKind === kind,
			);
		const coverage: Coverage = has("oab")
			? "oab"
			: has("proceeding")
				? "proceedings_only"
				: "none";
		const keys = new Set(
			stored.cursors.map((row) => `${row.source} ${row.targetKey}`),
		);
		const sources = automaticSource.map((source) =>
			sourceStatus(
				{
					source,
					disabled:
						source === "datajud" && !datajudEnabled ? DATAJUD_OFF : null,
					unlisted:
						expected.unknown.has("proceeding") ||
						(source === "djen" && expected.unknown.has("oab")),
					coverage,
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
		return {
			sources,
			coverage,
			cursors: stored.cursors,
			problems: stored.problems,
			now,
		};
	}

	/**
	 * Avisa quando um motivo passa da tolerância, quando ele piora (o dobro de alvos) e uma vez por dia enquanto
	 * dura. Um aviso só por vez, com o motivo mais grave na frente, e outro quando tudo voltou.
	 */
	async function updateAlerts(ctx: RequestContext, status: SourceStatus) {
		const { source, causes } = status;
		const now = clock.now();
		await db.run(ctx, async ({ tx, publish }) => {
			const rows = await tx
				.select()
				.from(sourceAlerts)
				.where(eq(sourceAlerts.source, source))
				.for("update");
			if (status.settled) {
				if (rows.length === 0) return;
				await tx.delete(sourceAlerts).where(eq(sourceAlerts.source, source));
				if (rows.some((row) => row.notifiedAt)) {
					await publish(syncRecovered, { source });
				}
				return;
			}
			const total = causes.some(({ cause }) => cause === "all");
			// Dentro de uma queda total, a falha de cada parte não é novidade nem se encerra.
			const covered = (cause: AlertCause) =>
				total && (cause === "oab" || cause === "partial");
			const current = causes.filter(({ cause }) => !covered(cause));
			const totalEndedAt = rows.find(({ cause }) => cause === "all")?.endedAt;

			const ringing: { cause: AlertCause; since: Date; news: boolean }[] = [];
			for (const { cause, since: seenSince, alarmsAt } of current) {
				const row = rows.find((candidate) => candidate.cause === cause);
				const open = row && !row.endedAt ? row : null;
				// Falha ao listar não guarda desde quando; quem sabe é o registro do aviso.
				const since = cause === "unlisted" && open ? open.since : seenSince;
				const delay = since.getTime() - seenSince.getTime();
				const affected = alarmsAt.filter((at) => {
					// Depois de uma queda total, cada alvo ganha tempo para voltar antes de virar aviso novo.
					const from = totalEndedAt
						? Math.max(
								at.getTime(),
								totalEndedAt.getTime() + ALERT_AFTER_MS[source],
							)
						: at.getTime();
					return now.getTime() >= from + delay;
				}).length;
				const news =
					affected > 0 && (!open?.notifiedAt || affected >= 2 * open.affected);
				if (affected > 0) ringing.push({ cause, since, news });
				const values = {
					since,
					endedAt: null,
					affected: news || !open ? affected : open.affected,
					notifiedAt: news ? now : (open?.notifiedAt ?? null),
				};
				await tx
					.insert(sourceAlerts)
					.values({ ...values, tenantId: ctx.tenantId, source, cause })
					.onConflictDoUpdate({
						target: [
							sourceAlerts.tenantId,
							sourceAlerts.source,
							sourceAlerts.cause,
						],
						set: values,
					});
			}
			for (const row of rows) {
				const gone =
					!covered(row.cause) &&
					!current.some(({ cause }) => cause === row.cause);
				if (gone && !row.endedAt) {
					await tx
						.update(sourceAlerts)
						.set({ endedAt: now })
						.where(eq(sourceAlerts.id, row.id));
				}
			}

			const lastNotified = Math.max(
				0,
				...rows.map((row) => row.notifiedAt?.getTime() ?? 0),
			);
			const reminder = now.getTime() - lastNotified >= REMINDER_MS;
			const reason =
				ringing.find(({ news }) => news) ?? (reminder ? ringing[0] : undefined);
			if (!reason) return;
			await tx
				.update(sourceAlerts)
				.set({ notifiedAt: now })
				.where(
					and(
						eq(sourceAlerts.source, source),
						eq(sourceAlerts.cause, reason.cause),
					),
				);
			await publish(syncFailing, {
				source,
				since: reason.since.toISOString(),
				detail:
					`${headline(reason.cause, sourceLabel(source))} ${status.detail ?? ""}`.trim(),
			});
		});
	}

	async function summary(
		ctx: RequestContext,
	): Promise<{ sources: SyncStatus[]; coverage: Coverage }> {
		const { sources, coverage } = await overview(ctx.tenantId);
		return {
			coverage,
			sources: sources.map(({ source, status, lastSuccessAt, detail }) => ({
				source,
				status,
				lastSuccessAt,
				detail,
			})),
		};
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
			for (const status of sources) await updateAlerts(ctx, status);
			await cursors.pruneRuns(ctx);
			if (expected.error) throw expected.error;
		},

		async status(ctx: RequestContext): Promise<SyncStatus[]> {
			return (await summary(ctx)).sources;
		},

		summary,

		async details(ctx: RequestContext): Promise<{
			sources: SourceStatus[];
			coverage: Coverage;
			targets: (Cursor & { status: SyncStatus["status"] })[];
			problems: Problem[];
		}> {
			assertHuman(ctx, "sync.details");
			const {
				sources,
				coverage,
				cursors: rows,
				problems,
				now,
			} = await overview(ctx.tenantId);
			return {
				sources,
				coverage,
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
					summary: `Pendência do ${sourceLabel(row.source)} foi conferida por uma pessoa.`,
				});
			});
		},
	};
}

const sourceLabel = (source: AutomaticSource) =>
	source === "djen" ? "DJEN" : "DataJud";

function headline(cause: AlertCause, source: string): string {
	const text: Record<AlertCause, string> = {
		all: `Nenhuma consulta ao ${source} está funcionando.`,
		oab: `A consulta pela OAB no ${source} não está funcionando: publicação nova pode não aparecer.`,
		unlisted: "O Rito não conseguiu abrir a lista do que consultar.",
		partial: `Parte dos processos está sem consulta em dia no ${source}.`,
		to_check: `Há registro do ${source} para conferir à mão.`,
	};
	return text[cause];
}
