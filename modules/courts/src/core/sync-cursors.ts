import type { CasesApi, IdentityApi, ProceedingSummary } from "@rito/contracts";
import type { ModuleDb, UnitOfWork } from "@rito/db";
import {
	type CivilDate,
	type Logger,
	type RequestContext,
	systemContext,
} from "@rito/module-kit";
import {
	and,
	asc,
	eq,
	inArray,
	isNull,
	lt,
	lte,
	ne,
	or,
	sql,
} from "drizzle-orm";
import {
	type AutomaticSource,
	type problemKind,
	syncCursors,
	syncProblems,
	syncRuns,
} from "../persistence/schema.ts";
import type { Clock } from "./clock.ts";
import { datajudIndex } from "./court-codes.ts";
import type { NoticeStore } from "./notice-store.ts";
import { oabKey } from "./oab.ts";
import { isExpectedFailure, isOutage, SourcePaused } from "./source-error.ts";
import { type Cursor, scheduleOf } from "./sync-status.ts";
import type { ItemToCheck } from "./unreadable.ts";

/** Igual ao tempo máximo do trabalho na fila. */
export const LEASE_SECONDS = 1_800;
/** Quem clica várias vezes em "sincronizar agora" não consulta o tribunal várias vezes. */
const FORCE_SPACING_MS = 2 * 60_000;
const FIRST_RETRY_MS = 15 * 60_000;
const MAX_RETRY_MS = 2 * 3_600_000;
/** Espera de quem nem chegou a ser consultado porque a fonte estava em pausa. */
const POSTPONE_MS = 10 * 60_000;

export interface SyncResult {
	added: number;
	skipped: number;
}

export interface Target {
	source: AutomaticSource;
	targetKind: Cursor["targetKind"];
	targetKey: string;
	lawyerName: string | null;
	proceedingId: string | null;
	courtCode: string | null;
}

const targetId = (
	target: Pick<Target, "source" | "targetKind" | "targetKey">,
) => `${target.source} ${target.targetKind} ${target.targetKey}`;

export interface ExpectedTargets {
	targets: Target[];
	proceedings: readonly ProceedingSummary[];
	/** O que não deu para listar. Sem a lista, os alvos desse tipo ficam como estão. */
	unknown: Set<Cursor["targetKind"]>;
	error: unknown;
}

export type SyncCursors = ReturnType<typeof createSyncCursors>;

export function createSyncCursors(input: {
	db: ModuleDb;
	identity: IdentityApi;
	cases: CasesApi;
	store: NoticeStore;
	clock: Clock;
	logger: Logger;
	datajudEnabled: boolean;
}) {
	const { db, identity, cases, store, clock, logger, datajudEnabled } = input;

	/** Sempre como rotina: caso oculto para agente também precisa ser consultado e contar na situação. */
	async function expectedTargets(tenantId: string): Promise<ExpectedTargets> {
		const ctx = systemContext(tenantId, "courts.targets");
		const [oabs, proceedings] = await Promise.allSettled([
			identity.listOabRegistrations(ctx),
			cases.listMonitoredProceedings(ctx),
		]);
		const result: ExpectedTargets = {
			targets: [],
			proceedings: [],
			unknown: new Set(),
			error: null,
		};
		if (oabs.status === "fulfilled") {
			for (const oab of oabs.value) {
				result.targets.push({
					source: "djen",
					targetKind: "oab",
					targetKey: oabKey(oab),
					lawyerName: oab.lawyerName,
					proceedingId: null,
					courtCode: null,
				});
			}
		} else {
			result.unknown.add("oab");
			result.error = oabs.reason;
		}
		if (proceedings.status === "fulfilled") {
			result.proceedings = proceedings.value;
			for (const proceeding of proceedings.value) {
				const target = {
					targetKind: "proceeding" as const,
					targetKey: proceeding.cnjNumber,
					lawyerName: null,
					proceedingId: proceeding.id,
					courtCode: proceeding.courtCode,
				};
				result.targets.push({ ...target, source: "djen" });
				if (datajudEnabled && datajudIndex(proceeding.courtCode)) {
					result.targets.push({ ...target, source: "datajud" });
				}
			}
		} else {
			result.unknown.add("proceeding");
			result.error = proceedings.reason;
		}
		return result;
	}

	return {
		expectedTargets,

		/**
		 * Deixa os cursores iguais ao que está cadastrado. Alvo que volta retoma de onde tinha parado, mas o
		 * sucesso antigo não conta: até ser consultado de novo, não está em dia.
		 */
		async reconcile(ctx: RequestContext): Promise<ExpectedTargets> {
			const expected = await expectedTargets(ctx.tenantId);
			const now = clock.now();
			await db.run(ctx, async (uow) => {
				const { tx } = uow;
				for (const proceeding of expected.proceedings) {
					await store.linkByCnj(ctx, uow, proceeding);
				}
				const existing = await tx.select().from(syncCursors);
				const byId = new Map(existing.map((row) => [targetId(row), row]));
				for (const target of expected.targets) {
					const cursor = byId.get(targetId(target));
					byId.delete(targetId(target));
					if (!cursor) {
						await tx
							.insert(syncCursors)
							.values({
								...target,
								tenantId: ctx.tenantId,
								active: true,
								activeSince: now,
								nextAttemptAt: now,
							})
							.onConflictDoNothing();
					} else if (!cursor.active) {
						await tx
							.update(syncCursors)
							.set({
								...target,
								active: true,
								activeSince: now,
								nextAttemptAt: now,
								lastAttemptAt: null,
								lastSuccessAt: null,
								failingSince: null,
								failures: 0,
								outage: false,
								skipped: 0,
								lastError: null,
							})
							.where(eq(syncCursors.id, cursor.id));
					} else if (
						cursor.lawyerName !== target.lawyerName ||
						cursor.proceedingId !== target.proceedingId
					) {
						await tx
							.update(syncCursors)
							.set({
								lawyerName: target.lawyerName,
								proceedingId: target.proceedingId,
							})
							.where(eq(syncCursors.id, cursor.id));
					}
				}
				const gone = [...byId.values()].filter(
					(row) => row.active && !expected.unknown.has(row.targetKind),
				);
				if (gone.length > 0) {
					await tx
						.update(syncCursors)
						.set({ active: false })
						.where(
							inArray(
								syncCursors.id,
								gone.map((row) => row.id),
							),
						);
				}
			});
			return expected;
		},

		due(ctx: RequestContext, force: boolean): Promise<Cursor[]> {
			return db.run(ctx, ({ tx }) =>
				tx
					.select()
					.from(syncCursors)
					.where(claimable(clock.now(), force))
					// Quem espera há mais tempo vai primeiro: alvo que sempre falha não toma a vez dos outros. No empate,
					// "oab" vem antes de "proceeding": é a consulta que pega processo ainda não cadastrado.
					.orderBy(
						sql`${syncCursors.lastAttemptAt} asc nulls first`,
						asc(syncCursors.targetKind),
						asc(syncCursors.nextAttemptAt),
					),
			);
		},

		/** Reserva o alvo e o devolve como estava antes. `null` se já está em consulta ou não precisa. */
		async claim(ctx: RequestContext, id: string, force: boolean) {
			const now = clock.now();
			return db.run(ctx, async ({ tx }) => {
				const [cursor] = await tx
					.select()
					.from(syncCursors)
					.where(and(eq(syncCursors.id, id), claimable(now, force)))
					.for("update");
				if (!cursor) return null;
				await tx
					.update(syncCursors)
					.set({
						lastAttemptAt: now,
						leaseUntil: new Date(now.getTime() + LEASE_SECONDS * 1000),
					})
					.where(eq(syncCursors.id, cursor.id));
				const [run] = await tx
					.insert(syncRuns)
					.values({
						tenantId: ctx.tenantId,
						cursorId: cursor.id,
						startedAt: now,
						outcome: "running",
					})
					.returning({ id: syncRuns.id });
				if (!run) throw new Error("sync run insert returned nothing");
				return { cursor, runId: run.id, startedAt: now };
			});
		},

		/**
		 * Executa a consulta reservada e registra o resultado. Falha do tribunal não derruba o trabalho:
		 * fica no cursor, com nova tentativa marcada. Fonte em pausa só adia: este alvo não chegou a falhar. Erro
		 * do próprio Rito também fica, e sobe para o log.
		 */
		async track(
			ctx: RequestContext,
			claimed: { cursor: Cursor; runId: string; startedAt: Date },
			work: () => Promise<SyncResult>,
		): Promise<void> {
			const { cursor, runId, startedAt } = claimed;
			try {
				const { added, skipped } = await work();
				await db.run(ctx, async ({ tx }) => {
					await tx
						.update(syncCursors)
						.set({
							lastSuccessAt: startedAt,
							failingSince: null,
							failures: 0,
							outage: false,
							skipped,
							lastError: null,
							leaseUntil: null,
							nextAttemptAt: new Date(
								startedAt.getTime() + scheduleOf(cursor).everyMs,
							),
						})
						.where(eq(syncCursors.id, cursor.id));
					await tx
						.update(syncRuns)
						.set({ outcome: "succeeded", finishedAt: clock.now(), added })
						.where(eq(syncRuns.id, runId));
				});
			} catch (error) {
				if (error instanceof SourcePaused) {
					const now = clock.now();
					await db.run(ctx, async ({ tx }) => {
						await tx
							.update(syncCursors)
							.set({
								lastAttemptAt: cursor.lastAttemptAt,
								leaseUntil: null,
								nextAttemptAt: new Date(now.getTime() + POSTPONE_MS),
							})
							.where(eq(syncCursors.id, cursor.id));
						await tx
							.update(syncRuns)
							.set({
								outcome: "postponed",
								finishedAt: now,
								error: error.message,
							})
							.where(eq(syncRuns.id, runId));
					});
					return;
				}
				const expected = isExpectedFailure(error);
				const message = expected ? error.message : "Erro interno do Rito.";
				logger.warn(
					{ err: error, source: cursor.source, cursorId: cursor.id },
					"court sync failed",
				);
				const now = clock.now();
				const delay = Math.min(
					FIRST_RETRY_MS * 2 ** Math.min(cursor.failures, 10),
					MAX_RETRY_MS,
				);
				await db.run(ctx, async ({ tx }) => {
					await tx
						.update(syncCursors)
						.set({
							failingSince: sql`coalesce(${syncCursors.failingSince}, ${startedAt.toISOString()}::timestamptz)`,
							failures: sql`${syncCursors.failures} + 1`,
							outage: isOutage(error),
							lastError: message,
							leaseUntil: null,
							nextAttemptAt: new Date(now.getTime() + delay),
						})
						.where(eq(syncCursors.id, cursor.id));
					await tx
						.update(syncRuns)
						.set({ outcome: "failed", finishedAt: now, error: message })
						.where(eq(syncRuns.id, runId));
				});
				if (!expected) throw error;
			}
		},

		/** Marca um período lido por inteiro, depois de gravado. Nunca volta atrás. */
		async advance(
			ctx: RequestContext,
			cursorId: string,
			window: { from: CivilDate; to: CivilDate },
		) {
			await db.run(ctx, ({ tx }) =>
				tx
					.update(syncCursors)
					.set({
						// `least` e `greatest` do PostgreSQL ignoram nulo.
						coveredFrom: sql`least(${syncCursors.coveredFrom}, ${window.from}::date)`,
						coveredThrough: sql`greatest(${syncCursors.coveredThrough}, ${window.to}::date)`,
					})
					.where(eq(syncCursors.id, cursorId)),
			);
		},

		/**
		 * Guarda o que uma pessoa precisa conferir e encerra o que voltou a ser lido. O que já foi conferido só
		 * reabre se o conteúdo mudar. Devolve quantos destes itens continuam abertos.
		 */
		async recordProblems(
			ctx: RequestContext,
			uow: UnitOfWork,
			source: AutomaticSource,
			found: {
				kind: (typeof problemKind)[number];
				items: readonly ItemToCheck[];
				readable: readonly string[];
			},
		): Promise<number> {
			const { tx } = uow;
			const { kind, items, readable } = found;
			const now = clock.now();
			let open = 0;
			for (const item of items) {
				await tx
					.insert(syncProblems)
					.values({
						...item,
						kind,
						tenantId: ctx.tenantId,
						source,
						foundAt: now,
					})
					.onConflictDoUpdate({
						target: [
							syncProblems.tenantId,
							syncProblems.source,
							syncProblems.kind,
							syncProblems.externalKey,
						],
						set: {
							raw: item.raw,
							reason: item.reason,
							foundAt: sql`case when ${syncProblems.resolvedAt} is null then ${syncProblems.foundAt} else excluded.found_at end`,
							resolvedAt: null,
							resolvedBy: null,
						},
						setWhere: or(
							ne(syncProblems.raw, item.raw),
							isNull(syncProblems.resolvedBy),
						),
					});
				const [row] = await tx
					.select({ id: syncProblems.id })
					.from(syncProblems)
					.where(
						and(
							eq(syncProblems.source, source),
							eq(syncProblems.kind, kind),
							eq(syncProblems.externalKey, item.externalKey),
							isNull(syncProblems.resolvedAt),
						),
					);
				if (row) open += 1;
			}
			if (readable.length > 0) {
				await tx
					.update(syncProblems)
					.set({ resolvedAt: now })
					.where(
						and(
							eq(syncProblems.source, source),
							eq(syncProblems.kind, "unreadable"),
							isNull(syncProblems.resolvedAt),
							inArray(syncProblems.externalKey, [...readable]),
						),
					);
			}
			const present = [
				...readable,
				...(kind === "unreadable" ? items.map((item) => item.externalKey) : []),
			];
			if (present.length > 0) {
				// A que tinha sumido voltou. Se sumir de novo, é outra pendência.
				await tx
					.delete(syncProblems)
					.where(
						and(
							eq(syncProblems.source, source),
							eq(syncProblems.kind, "missing"),
							inArray(syncProblems.externalKey, present),
						),
					);
			}
			return open;
		},

		async pruneRuns(ctx: RequestContext) {
			const limit = new Date(clock.now().getTime() - 90 * 86_400_000);
			await db.run(ctx, ({ tx }) =>
				tx.delete(syncRuns).where(lt(syncRuns.startedAt, limit)),
			);
		},
	};
}

function claimable(now: Date, force: boolean) {
	return and(
		eq(syncCursors.active, true),
		or(isNull(syncCursors.leaseUntil), lte(syncCursors.leaseUntil, now)),
		force
			? or(
					isNull(syncCursors.lastAttemptAt),
					lte(
						syncCursors.lastAttemptAt,
						new Date(now.getTime() - FORCE_SPACING_MS),
					),
				)
			: lte(syncCursors.nextAttemptAt, now),
	);
}
