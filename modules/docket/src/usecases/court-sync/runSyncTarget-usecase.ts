import type { ModuleDb } from "@rito/db";
import type { Logger, RequestContext } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import {
	type SyncCursorRecord,
	SyncCursorRepository,
} from "../../repositories/sync-cursor-repository.ts";
import { SyncRunRepository } from "../../repositories/sync-run-repository.ts";
import { claimFilter } from "./claim-filter.ts";
import {
	isExpectedFailure,
	isOutage,
	type SourceError,
	SourcePaused,
} from "./source-error.ts";
import { LEASE_SECONDS } from "./sync-jobs.ts";
import { scheduleOf } from "./sync-status.ts";

const FIRST_RETRY_MS = 15 * 60_000;
const MAX_RETRY_MS = 2 * 3_600_000;
/** Espera de quem nem chegou a ser consultado porque a fonte estava em pausa. */
const POSTPONE_MS = 10 * 60_000;

/** O que uma consulta conseguiu. */
export interface SyncResult {
	added: number;
	/** Leu tudo, menos uns dias que o tribunal não entrega. Não é falha a repetir com pressa, mas não está em dia. */
	incomplete: { error: SourceError; retrySoon: boolean } | null;
}

/** O alvo reservado, como estava antes da reserva. */
interface Claim {
	cursor: SyncCursorRecord;
	runId: string;
	startedAt: Date;
}

/**
 * Reserva o alvo, executa a consulta e registra o resultado. Não faz nada se ele já está em consulta ou não
 * precisa. Falha do tribunal não derruba o trabalho: fica no cursor, com nova tentativa marcada. Fonte em pausa
 * só adia: este alvo não chegou a falhar. Erro do próprio Rito também fica, e sobe para o log.
 */
export class RunSyncTargetUseCase {
	readonly #db: ModuleDb;
	readonly #clock: Clock;
	readonly #logger: Logger;

	constructor(deps: { db: ModuleDb; clock: Clock; logger: Logger }) {
		this.#db = deps.db;
		this.#clock = deps.clock;
		this.#logger = deps.logger;
	}

	async execute(
		ctx: RequestContext,
		target: { cursorId: string; force: boolean },
		work: (cursor: SyncCursorRecord) => Promise<SyncResult>,
	): Promise<void> {
		const claim = await this.#claim(ctx, target);
		if (!claim) return;
		try {
			await this.#finish(ctx, claim, await work(claim.cursor));
		} catch (error) {
			if (error instanceof SourcePaused) {
				await this.#postpone(ctx, claim, error);
				return;
			}
			await this.#fail(ctx, claim, error);
			if (!isExpectedFailure(error)) throw error;
		}
	}

	async #claim(
		ctx: RequestContext,
		{ cursorId, force }: { cursorId: string; force: boolean },
	): Promise<Claim | null> {
		const now = this.#clock.now();
		return this.#db.run(ctx, async ({ tx }) => {
			const cursors = new SyncCursorRepository(tx);
			const cursor = await cursors.lockClaimable(
				cursorId,
				claimFilter(now, force),
			);
			if (!cursor) return null;
			await cursors.update(cursor.id, {
				lastAttemptAt: now,
				leaseUntil: new Date(now.getTime() + LEASE_SECONDS * 1000),
			});
			const runId = await new SyncRunRepository(tx).start({
				tenantId: ctx.tenantId,
				cursorId: cursor.id,
				startedAt: now,
			});
			return { cursor, runId, startedAt: now };
		});
	}

	async #finish(
		ctx: RequestContext,
		{ cursor, runId, startedAt }: Claim,
		{ added, incomplete }: SyncResult,
	) {
		if (incomplete) {
			this.#logger.warn(
				{ err: incomplete.error, source: cursor.source, cursorId: cursor.id },
				"court sync incomplete",
			);
		}
		const nextAttemptAt = new Date(
			startedAt.getTime() +
				(incomplete?.retrySoon ? FIRST_RETRY_MS : scheduleOf(cursor).everyMs),
		);
		await this.#db.run(ctx, async ({ tx }) => {
			const cursors = new SyncCursorRepository(tx);
			if (incomplete) {
				await cursors.recordIncomplete(cursor.id, {
					startedAt,
					nextAttemptAt,
					error: incomplete.error.message,
				});
			} else {
				await cursors.recordSuccess(cursor.id, { startedAt, nextAttemptAt });
			}
			await new SyncRunRepository(tx).finish(runId, {
				outcome: incomplete ? "failed" : "succeeded",
				finishedAt: this.#clock.now(),
				added,
				error: incomplete?.error.message ?? null,
			});
		});
	}

	async #postpone(
		ctx: RequestContext,
		{ cursor, runId }: Claim,
		error: SourcePaused,
	) {
		const now = this.#clock.now();
		await this.#db.run(ctx, async ({ tx }) => {
			await new SyncCursorRepository(tx).update(cursor.id, {
				lastAttemptAt: cursor.lastAttemptAt,
				leaseUntil: null,
				nextAttemptAt: new Date(now.getTime() + POSTPONE_MS),
			});
			await new SyncRunRepository(tx).finish(runId, {
				outcome: "postponed",
				finishedAt: now,
				error: error.message,
			});
		});
	}

	async #fail(
		ctx: RequestContext,
		{ cursor, runId, startedAt }: Claim,
		error: unknown,
	) {
		const message = isExpectedFailure(error)
			? error.message
			: "Erro interno do Rito.";
		this.#logger.warn(
			{ err: error, source: cursor.source, cursorId: cursor.id },
			"court sync failed",
		);
		const now = this.#clock.now();
		const delay = Math.min(
			FIRST_RETRY_MS * 2 ** Math.min(cursor.failures, 10),
			MAX_RETRY_MS,
		);
		await this.#db.run(ctx, async ({ tx }) => {
			await new SyncCursorRepository(tx).recordFailure(cursor.id, {
				startedAt,
				nextAttemptAt: new Date(now.getTime() + delay),
				error: message,
				outage: isOutage(error),
			});
			await new SyncRunRepository(tx).finish(runId, {
				outcome: "failed",
				finishedAt: now,
				error: message,
			});
		});
	}
}
