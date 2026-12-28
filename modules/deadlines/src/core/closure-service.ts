import type { ModuleDb, Transaction } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertRole,
	type CivilDate,
	daysBetween,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { and, asc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import {
	courtClosures,
	deadlineHistory,
	deadlines,
} from "../persistence/schema.ts";
import { calculate, type OfficeClosure } from "./calculate.ts";
import { formatDate } from "./text.ts";

export interface ClosureInput {
	courtCode: string;
	locality: string | null;
	startsOn: CivilDate;
	endsOn: CivilDate;
	kind: "closed" | "suspended";
	reason: string;
	source: string | null;
}

export async function loadClosures(
	tx: Transaction,
	courtCode: string,
): Promise<OfficeClosure[]> {
	return tx
		.select({
			startsOn: courtClosures.startsOn,
			endsOn: courtClosures.endsOn,
			kind: courtClosures.kind,
			reason: courtClosures.reason,
			locality: courtClosures.locality,
		})
		.from(courtClosures)
		.where(eq(courtClosures.courtCode, courtCode))
		.orderBy(asc(courtClosures.startsOn));
}

export function createClosureService(db: ModuleDb) {
	return {
		list: (ctx: RequestContext, filter: { courtCode?: string | undefined }) =>
			db.run(ctx, ({ tx }) =>
				tx
					.select()
					.from(courtClosures)
					.where(
						filter.courtCode
							? eq(courtClosures.courtCode, filter.courtCode)
							: undefined,
					)
					.orderBy(asc(courtClosures.startsOn), asc(courtClosures.id))
					.limit(500),
			),

		/** Adia prazos futuros, por isso só dono ou administrador cadastra. */
		async create(ctx: RequestContext, input: ClosureInput) {
			assertHuman(ctx, "court_closure.create");
			assertRole(ctx, ["owner", "admin"]);
			const length = daysBetween(input.startsOn, input.endsOn);
			if (length < 0 || length > 60) {
				throw new AppError(
					"invalid_input",
					"O fim deve ser igual ou depois do início, com no máximo 60 dias.",
				);
			}
			const { userId } = ctx.actor;
			return db.run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.insert(courtClosures)
					.values({ ...input, tenantId: ctx.tenantId, createdByUserId: userId })
					.returning();
				if (!row) throw new Error("closure insert failed");
				await audit({
					action: "court_closure.created",
					entityType: "court_closure",
					entityId: row.id,
					summary: `Feriado ou suspensão no ${row.courtCode} de ${formatDate(row.startsOn)} a ${formatDate(row.endsOn)} cadastrado.`,
				});
				return row;
			});
		},

		/** Quem contou com o feriado pode vencer antes: avisa em cada prazo em aberto, sem mudar a data. */
		async remove(ctx: RequestContext, id: string) {
			assertHuman(ctx, "court_closure.delete");
			assertRole(ctx, ["owner", "admin"]);
			const { userId } = ctx.actor;
			return db.run(ctx, async ({ tx, audit }) => {
				const [removed] = await tx
					.delete(courtClosures)
					.where(eq(courtClosures.id, id))
					.returning();
				if (!removed) throw notFound("Feriado");
				const remaining = await loadClosures(tx, removed.courtCode);
				const pending = await tx
					.select()
					.from(deadlines)
					.where(
						and(
							inArray(deadlines.status, ["proposed", "open"]),
							isNotNull(deadlines.calculation),
							gte(deadlines.dueOn, removed.startsOn),
						),
					)
					.for("update");
				const affected: string[] = [];
				for (const row of pending) {
					if (row.calculation?.input.courtCode !== removed.courtCode) continue;
					const { dueOn } = calculate(row.calculation.input, remaining);
					if (dueOn >= row.calculation.result.dueOn) continue;
					affected.push(row.id);
					await tx
						.update(deadlines)
						.set({
							version: row.version + 1,
							warnings: [
								`O feriado "${removed.reason}" foi apagado do Rito. Sem ele, este prazo vence em ${formatDate(dueOn)}. Confira e altere a data.`,
								...row.warnings,
							],
						})
						.where(eq(deadlines.id, row.id));
					await tx.insert(deadlineHistory).values({
						tenantId: ctx.tenantId,
						deadlineId: row.id,
						action: "closure_removed",
						actorKind: "user",
						actorUserId: userId,
						changes: {},
						reason: removed.reason,
					});
				}
				await audit({
					action: "court_closure.deleted",
					entityType: "court_closure",
					entityId: id,
					summary: `Feriado ou suspensão no ${removed.courtCode} de ${formatDate(removed.startsOn)} apagado. ${affected.length} prazo(s) em aberto para conferir.`,
				});
				return { affectedDeadlineIds: affected };
			});
		},
	};
}
export type ClosureService = ReturnType<typeof createClosureService>;
