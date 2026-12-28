import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import { SyncCursorRepository } from "../../repositories/sync-cursor-repository.ts";
import { linkProceedingNotices } from "../notices/link-proceeding-notices.ts";
import type {
	ExpectedTargets,
	ListSyncTargetsUseCase,
	SyncTarget,
} from "./listSyncTargets-usecase.ts";

const idOf = (
	target: Pick<SyncTarget, "source" | "targetKind" | "targetKey">,
) => `${target.source} ${target.targetKind} ${target.targetKey}`;

/**
 * Deixa os cursores iguais ao que está cadastrado. Alvo que volta retoma de onde tinha parado, mas o
 * sucesso antigo não conta: até ser consultado de novo, não está em dia.
 */
export class ReconcileSyncTargetsUseCase {
	readonly #db: ModuleDb;
	readonly #listSyncTargets: ListSyncTargetsUseCase;
	readonly #clock: Clock;

	constructor(deps: {
		db: ModuleDb;
		listSyncTargets: ListSyncTargetsUseCase;
		clock: Clock;
	}) {
		this.#db = deps.db;
		this.#listSyncTargets = deps.listSyncTargets;
		this.#clock = deps.clock;
	}

	async execute(ctx: RequestContext): Promise<ExpectedTargets> {
		const expected = await this.#listSyncTargets.execute(ctx);
		const now = this.#clock.now();
		await this.#db.run(ctx, async (uow) => {
			for (const proceeding of expected.proceedings) {
				await linkProceedingNotices(ctx, uow, proceeding);
			}
			const cursors = new SyncCursorRepository(uow.tx);
			const existing = await cursors.listAll();
			const byId = new Map(existing.map((row) => [idOf(row), row]));
			for (const target of expected.targets) {
				const cursor = byId.get(idOf(target));
				byId.delete(idOf(target));
				if (!cursor) {
					await cursors.create({
						...target,
						tenantId: ctx.tenantId,
						active: true,
						activeSince: now,
						nextAttemptAt: now,
					});
				} else if (!cursor.active) {
					await cursors.update(cursor.id, {
						...target,
						active: true,
						activeSince: now,
						nextAttemptAt: now,
						lastAttemptAt: null,
						lastSuccessAt: null,
						failingSince: null,
						failures: 0,
						outage: false,
						lastError: null,
					});
				} else if (
					cursor.lawyerName !== target.lawyerName ||
					cursor.proceedingId !== target.proceedingId
				) {
					await cursors.update(cursor.id, {
						lawyerName: target.lawyerName,
						proceedingId: target.proceedingId,
					});
				}
			}
			const gone = [...byId.values()].filter(
				(row) => row.active && !expected.unknown.has(row.targetKind),
			);
			if (gone.length > 0) await cursors.deactivate(gone.map(({ id }) => id));
		});
		return expected;
	}
}
