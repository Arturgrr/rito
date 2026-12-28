import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { eq } from "drizzle-orm";
import { datajudSnapshots } from "../persistence/schema.ts";
import type { Clock } from "./clock.ts";
import { datajudIndex } from "./court-codes.ts";
import type { CourtSecrecy } from "./court-secrecy.ts";
import type { DatajudClient } from "./datajud-client.ts";
import { SourceError } from "./source-error.ts";
import type { SyncCursors } from "./sync-cursors.ts";

const MOVEMENT_BATCH = 500;

export function createDatajudSync(input: {
	db: ModuleDb;
	client: DatajudClient;
	cases: CasesApi;
	cursors: SyncCursors;
	secrecy: CourtSecrecy;
	clock: Clock;
}) {
	const { db, client, cases, cursors, secrecy, clock } = input;

	/**
	 * `nivelSigilo` que passou a ser maior que zero fecha o processo ANTES de gravar andamentos. Se falhar, a
	 * consulta falha e é refeita. Nível que já era conhecido não repete: a pessoa pode ter liberado depois.
	 */
	async function closeIfSecret(
		ctx: RequestContext,
		target: { cnjNumber: string; proceedingId: string },
		level: number | null,
	) {
		if (!level) return;
		const [known] = await db.run(ctx, ({ tx }) =>
			tx
				.select({ level: datajudSnapshots.secrecyLevel })
				.from(datajudSnapshots)
				.where(eq(datajudSnapshots.proceedingId, target.proceedingId)),
		);
		if (known?.level) return;
		const current = await cases.findProceedingByCnj(ctx, target.cnjNumber);
		await secrecy.close(ctx, {
			id: target.proceedingId,
			sealed: current?.sealed ?? false,
		});
	}

	return {
		async run(ctx: RequestContext, cursorId: string, force: boolean) {
			const claimed = await cursors.claim(ctx, cursorId, force);
			if (!claimed) return;
			const { targetKey: cnjNumber, proceedingId, courtCode } = claimed.cursor;
			await cursors.track(ctx, claimed, async () => {
				const index = courtCode ? datajudIndex(courtCode) : null;
				if (!proceedingId || !courtCode || !index) {
					throw new Error("datajud cursor without proceeding or court");
				}
				const result = await client.find(index, cnjNumber);
				await closeIfSecret(
					ctx,
					{ cnjNumber, proceedingId },
					result.secrecyLevel,
				);
				let added = 0;
				for (let at = 0; at < result.movements.length; at += MOVEMENT_BATCH) {
					const appended = await cases.appendMovements(ctx, {
						proceedingId,
						source: "datajud",
						movements: result.movements.slice(at, at + MOVEMENT_BATCH),
					});
					added += appended.added;
				}
				const values = {
					cnjNumber,
					courtCode,
					found: result.found,
					className: result.className,
					court: result.court,
					secrecyLevel: result.secrecyLevel,
					sourceUpdatedAt: result.sourceUpdatedAt,
					movementCount: result.movements.length,
					latestMovementAt: lastDate(result.movements),
					checkedAt: clock.now(),
				};
				await db.run(ctx, async (uow) => {
					await cursors.recordProblems(ctx, uow, "datajud", {
						kind: "unreadable",
						items: result.unreadable,
						readable: [],
					});
					// Resposta incompleta não substitui o que se sabia do processo.
					if (result.partial) return;
					await uow.tx
						.insert(datajudSnapshots)
						.values({ ...values, tenantId: ctx.tenantId, proceedingId })
						.onConflictDoUpdate({
							target: [
								datajudSnapshots.tenantId,
								datajudSnapshots.proceedingId,
							],
							set: values,
						});
				});
				if (result.partial) {
					throw new SourceError(
						"O DataJud respondeu incompleto: podem faltar andamentos.",
					);
				}
				return { added, skipped: 0 };
			});
		},
	};
}

function lastDate(movements: readonly { occurredAt: string }[]): Date | null {
	const last = movements.at(-1);
	return last ? new Date(last.occurredAt) : null;
}
