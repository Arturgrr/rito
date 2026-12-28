import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import type {
	DatajudProvider,
	DatajudResult,
} from "../../providers/datajud-provider.ts";
import { DatajudSnapshotRepository } from "../../repositories/datajud-snapshot-repository.ts";
import type { SyncCursorRecord } from "../../repositories/sync-cursor-repository.ts";
import type { SealProceedingUseCase } from "../notices/sealProceeding-usecase.ts";
import { datajudIndex } from "./court-codes.ts";
import type {
	RunSyncTargetUseCase,
	SyncResult,
} from "./runSyncTarget-usecase.ts";
import { SourceError } from "./source-error.ts";
import { recordProblems } from "./sync-problems.ts";

const MOVEMENT_BATCH = 500;

/** Traz os andamentos de um processo no DataJud. */
export class SyncDatajudTargetUseCase {
	readonly #db: ModuleDb;
	readonly #datajud: DatajudProvider | null;
	readonly #cases: CasesApi;
	readonly #runSyncTarget: RunSyncTargetUseCase;
	readonly #sealProceeding: SealProceedingUseCase;
	readonly #clock: Clock;

	constructor(deps: {
		db: ModuleDb;
		datajud: DatajudProvider | null;
		cases: CasesApi;
		runSyncTarget: RunSyncTargetUseCase;
		sealProceeding: SealProceedingUseCase;
		clock: Clock;
	}) {
		this.#db = deps.db;
		this.#datajud = deps.datajud;
		this.#cases = deps.cases;
		this.#runSyncTarget = deps.runSyncTarget;
		this.#sealProceeding = deps.sealProceeding;
		this.#clock = deps.clock;
	}

	async execute(
		ctx: RequestContext,
		target: { cursorId: string; force: boolean },
	): Promise<void> {
		const datajud = this.#datajud;
		// Sem chave não há o que consultar; o cursor sai de uso na próxima rotina.
		if (!datajud) return;
		await this.#runSyncTarget.execute(ctx, target, (cursor) =>
			this.#read(ctx, datajud, cursor),
		);
	}

	async #read(
		ctx: RequestContext,
		datajud: DatajudProvider,
		{ targetKey: cnjNumber, proceedingId, courtCode }: SyncCursorRecord,
	): Promise<SyncResult> {
		const index = courtCode ? datajudIndex(courtCode) : null;
		if (!proceedingId || !courtCode || !index) {
			throw new Error("datajud cursor without proceeding or court");
		}
		const result = await datajud.find(index, cnjNumber);
		await this.#sealIfSecret(
			ctx,
			{ cnjNumber, proceedingId },
			result.secrecyLevel,
		);
		let added = 0;
		for (let at = 0; at < result.movements.length; at += MOVEMENT_BATCH) {
			const appended = await this.#cases.appendMovements(ctx, {
				proceedingId,
				source: "datajud",
				movements: result.movements.slice(at, at + MOVEMENT_BATCH),
			});
			added += appended.added;
		}
		await this.#save(ctx, { cnjNumber, proceedingId, courtCode }, result);
		if (result.partial) {
			throw new SourceError(
				"O DataJud respondeu incompleto: podem faltar andamentos.",
			);
		}
		return { added, incomplete: null };
	}

	/**
	 * `nivelSigilo` que passou a ser maior que zero fecha o processo ANTES de gravar andamentos. Se falhar, a
	 * consulta falha e é refeita. Nível que já era conhecido não repete: a pessoa pode ter liberado depois.
	 */
	async #sealIfSecret(
		ctx: RequestContext,
		target: { cnjNumber: string; proceedingId: string },
		level: number | null,
	) {
		if (!level) return;
		const known = await this.#db.run(ctx, ({ tx }) =>
			new DatajudSnapshotRepository(tx).findByProceeding(target.proceedingId),
		);
		if (known?.secrecyLevel) return;
		const current = await this.#cases.findProceedingByCnj(
			ctx,
			target.cnjNumber,
		);
		await this.#sealProceeding.execute(ctx, {
			id: target.proceedingId,
			sealed: current?.sealed ?? false,
		});
	}

	async #save(
		ctx: RequestContext,
		target: { cnjNumber: string; proceedingId: string; courtCode: string },
		result: DatajudResult,
	) {
		const { proceedingId, cnjNumber, courtCode } = target;
		const now = this.#clock.now();
		await this.#db.run(ctx, async (uow) => {
			await recordProblems(
				ctx,
				uow,
				"datajud",
				"unreadable",
				result.unreadable,
				now,
			);
			// Resposta incompleta não substitui o que se sabia do processo.
			if (result.partial) return;
			const last = result.movements.at(-1);
			await new DatajudSnapshotRepository(uow.tx).save(
				{ tenantId: ctx.tenantId, proceedingId },
				{
					cnjNumber,
					courtCode,
					found: result.found,
					className: result.className,
					court: result.court,
					secrecyLevel: result.secrecyLevel,
					sourceUpdatedAt: result.sourceUpdatedAt,
					movementCount: result.movements.length,
					latestMovementAt: last ? new Date(last.occurredAt) : null,
					checkedAt: now,
				},
			);
		});
	}
}
