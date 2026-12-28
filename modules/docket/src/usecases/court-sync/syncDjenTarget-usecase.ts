import type { ModuleDb } from "@rito/db";
import { type CivilDate, type RequestContext, today } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import type { DjenProvider } from "../../providers/djen-provider.ts";
import { NoticeCommunicationRepository } from "../../repositories/notice-communication-repository.ts";
import {
	type SyncCursorRecord,
	SyncCursorRepository,
} from "../../repositories/sync-cursor-repository.ts";
import { newProgress, type Progress } from "./djen-pages.ts";
import { DjenTargetReader, type StuckElsewhere } from "./djen-target-reader.ts";
import { daysIn, type Window, windowsFor, without } from "./djen-windows.ts";
import type {
	RunSyncTargetUseCase,
	SyncResult,
} from "./runSyncTarget-usecase.ts";
import type { SaveDjenReadingUseCase } from "./saveDjenReading-usecase.ts";
import { attempt, SourceError, SourcePaused } from "./source-error.ts";
import { recordProblems } from "./sync-problems.ts";

/** Um dia que falha para muitos alvos é pedido de novo por um deles de cada vez, com este intervalo. */
const STUCK_RETRY_MS = 3 * 3_600_000;
/** Dias citados no aviso; o resto vira contagem. */
const MAX_DAYS_IN_MESSAGE = 5;

/** Traz do DJEN as publicações de uma OAB ou de um processo. */
export class SyncDjenTargetUseCase {
	readonly #db: ModuleDb;
	readonly #djen: DjenProvider;
	readonly #runSyncTarget: RunSyncTargetUseCase;
	readonly #saveDjenReading: SaveDjenReadingUseCase;
	readonly #clock: Clock;

	constructor(deps: {
		db: ModuleDb;
		djen: DjenProvider;
		runSyncTarget: RunSyncTargetUseCase;
		saveDjenReading: SaveDjenReadingUseCase;
		clock: Clock;
	}) {
		this.#db = deps.db;
		this.#djen = deps.djen;
		this.#runSyncTarget = deps.runSyncTarget;
		this.#saveDjenReading = deps.saveDjenReading;
		this.#clock = deps.clock;
	}

	async execute(
		ctx: RequestContext,
		target: { cursorId: string; force: boolean },
	): Promise<void> {
		await this.#runSyncTarget.execute(ctx, target, async (cursor) => {
			const progress = newProgress();
			try {
				return await this.#read(ctx, cursor, progress);
			} catch (error) {
				if (error instanceof SourcePaused && progress.failure) {
					throw progress.failure;
				}
				throw error;
			}
		});
	}

	async #read(
		ctx: RequestContext,
		cursor: SyncCursorRecord,
		progress: Progress,
	): Promise<SyncResult> {
		const hints = await this.#stuckElsewhere(ctx, cursor);
		const reader = new DjenTargetReader({
			ctx,
			cursor,
			progress,
			hints,
			djen: this.#djen,
			saveDjenReading: this.#saveDjenReading,
			clock: this.#clock,
		});
		const checkVanished = (window: Window) =>
			attempt(() => this.#assertNothingVanished(ctx, cursor, window, progress));
		const known = [...cursor.stuckDays];
		for (const day of known) {
			progress.stuck.set(day, "O DJEN não entrega este dia.");
		}
		const windows = windowsFor(cursor, today(this.#clock.now()));
		// Um período com problema não impede de gravar os outros, mas a marca de "lido até" para antes do primeiro.
		const failures = new Map<Window, SourceError>();
		const unread: { window: Window; piece: Window; error: SourceError }[] = [];

		if (this.#djen.recovering) await reader.probe();
		for (const window of windows) {
			for (const piece of without(window, known)) {
				const suspect = daysIn(piece, hints.all).length > 0;
				const error = await reader.read({ ...piece, suspect });
				if (error) unread.push({ window, piece, error });
			}
			if (unread.length > 0) continue;
			const vanished = await checkVanished(window);
			if (vanished) failures.set(window, vanished);
			if (failures.size > 0) continue;
			await this.#advance(ctx, cursor, window, [...progress.stuck.keys()]);
		}
		// Se nada respondeu num período, não adianta procurar nos outros: ficam todos com a falha.
		let gaveUp = false;
		for (const { window, piece, error } of unread.reverse()) {
			gaveUp ||= (await reader.readAround(piece, error)) !== null;
			if (gaveUp) failures.set(window, error);
		}
		// Por último e um a um: os dias que já se sabia que falham.
		const retry = known.some((day) => !hints.recent.has(day));
		if (known.length > 0 && !retry) progress.assumed = true;
		for (const day of retry ? known : []) {
			const error = await reader.read({ from: day, to: day, suspect: true });
			if (error) progress.stuck.set(day, error.message);
			else progress.stuck.delete(day);
		}
		const stuck = [...progress.stuck.keys()].sort();
		if (known.length + stuck.length > 0) {
			await this.#saveStuckDays(ctx, cursor, stuck, !progress.assumed);
		}
		for (const window of windows) {
			const failure = failures.get(window) ?? (await checkVanished(window));
			if (failure) throw failure;
			await this.#advance(ctx, cursor, window, stuck);
		}
		if (stuck.length === 0) return { added: progress.added, incomplete: null };
		return {
			added: progress.added,
			incomplete: {
				error: new SourceError(
					stuckMessage(stuck, progress.stuck),
					progress.failure
						? {
								cause: progress.failure,
								httpStatus: progress.failure.httpStatus,
							}
						: {},
				),
				// Dia que falhou agora, e só para este alvo, pode ter sido um tropeço.
				retrySoon: stuck.some(
					(day) => !known.includes(day) && !hints.all.has(day),
				),
			},
		};
	}

	/**
	 * Publicação ativa que já veio por este alvo e agora não veio: ou a resposta está incompleta, ou o tribunal
	 * a retirou. O Rito não sabe qual, então não dá o período por lido até ela voltar ou alguém conferir.
	 */
	async #assertNothingVanished(
		ctx: RequestContext,
		cursor: SyncCursorRecord,
		window: Window,
		progress: Progress,
	) {
		const known = await this.#db.run(ctx, ({ tx }) =>
			new NoticeCommunicationRepository(tx).listActiveOfTarget(cursor, window),
		);
		const missing = known.filter(
			(item) =>
				!progress.seen.has(item.key) && !progress.stuck.has(item.availableOn),
		);
		if (missing.length === 0) return;
		const open = await this.#db.run(ctx, (uow) =>
			recordProblems(
				ctx,
				uow,
				"djen",
				"missing",
				missing.map(({ key, ...summary }) => ({
					externalKey: key,
					reason: "o DJEN deixou de mostrar esta publicação",
					raw: JSON.stringify(summary),
				})),
				this.#clock.now(),
			),
		);
		if (open === 0) return;
		throw new SourceError(
			"O DJEN deixou de mostrar publicação que já tinha mostrado: a resposta pode estar incompleta.",
		);
	}

	async #stuckElsewhere(
		ctx: RequestContext,
		cursor: SyncCursorRecord,
	): Promise<StuckElsewhere> {
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new SyncCursorRepository(tx).listStuckElsewhere(cursor),
		);
		const limit = this.#clock.now().getTime() - STUCK_RETRY_MS;
		const recent = rows.filter(
			({ triedAt }) => triedAt !== null && triedAt.getTime() > limit,
		);
		return {
			all: new Set(rows.flatMap(({ days }) => days)),
			recent: new Set(recent.flatMap(({ days }) => days)),
		};
	}

	async #advance(
		ctx: RequestContext,
		cursor: SyncCursorRecord,
		window: Window,
		stuckDays: readonly CivilDate[],
	) {
		await this.#db.run(ctx, ({ tx }) =>
			new SyncCursorRepository(tx).advance(cursor.id, window, stuckDays),
		);
	}

	/** `tried`: todos eles foram pedidos ao tribunal agora. */
	async #saveStuckDays(
		ctx: RequestContext,
		cursor: SyncCursorRecord,
		stuckDays: CivilDate[],
		tried: boolean,
	) {
		await this.#db.run(ctx, ({ tx }) =>
			new SyncCursorRepository(tx).update(cursor.id, {
				stuckDays,
				...(tried ? { stuckTriedAt: this.#clock.now() } : {}),
			}),
		);
	}
}

function stuckMessage(
	days: readonly CivilDate[],
	reasons: ReadonlyMap<CivilDate, string>,
): string {
	const named = days
		.slice(0, MAX_DAYS_IN_MESSAGE)
		.map((day) => day.split("-").reverse().join("/"))
		.join(", ");
	const others = days.length - MAX_DAYS_IN_MESSAGE;
	const rest = others > 0 ? ` e mais ${others} dia(s)` : "";
	return `Falta ler ${named}${rest}. ${reasons.get(days.at(-1) ?? "") ?? ""}`.trim();
}
