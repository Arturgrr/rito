import { deadlineChanged } from "@rito/contracts";
import type { Transaction, UnitOfWork } from "@rito/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { type deadlines, tasks } from "../../database/schema/index.ts";

export type DeadlineRow = typeof deadlines.$inferSelect;
type Changes = Record<string, { from: string | null; to: string | null }>;

export function eventOf(row: DeadlineRow) {
	return {
		deadlineId: row.id,
		caseId: row.caseId,
		title: row.title,
		dueOn: row.dueOn,
		earliestOn: row.earliestOn,
		needsReading: row.needsReading,
		noticeAvailableOn: row.noticeAvailableOn,
	};
}

/** Quem guarda cópia do prazo só precisa saber se mudou a data, a dúvida, o título ou o caso. */
export async function publishChange(
	{ publish }: UnitOfWork,
	before: DeadlineRow,
	after: DeadlineRow,
): Promise<void> {
	if (
		before.dueOn === after.dueOn &&
		before.earliestOn === after.earliestOn &&
		before.needsReading === after.needsReading &&
		before.title === after.title &&
		before.caseId === after.caseId &&
		before.status === after.status
	) {
		return;
	}
	await publish(deadlineChanged, {
		...eventOf(after),
		status: after.status,
		previousDueOn: before.dueOn,
	});
}

export function changesBetween(
	before: DeadlineRow,
	after: DeadlineRow,
): Changes {
	const changes: Changes = {};
	for (const field of [
		"title",
		"notes",
		"status",
		"dueOn",
		"caseId",
	] as const) {
		if (before[field] !== after[field]) {
			changes[field] = { from: before[field], to: after[field] };
		}
	}
	const oldDate = before.calculation?.result.dueOn ?? null;
	const newDate = after.calculation?.result.dueOn ?? null;
	if (oldDate !== newDate) {
		changes.calculatedDueOn = { from: oldDate, to: newDate };
	}
	return changes;
}

/** A tarefa que seguia o caso do prazo vai junto; a que uma pessoa ligou a outro caso fica. */
export async function moveTasks(
	tx: Transaction,
	before: Pick<DeadlineRow, "id" | "caseId">,
	caseId: string | null,
): Promise<void> {
	if (before.caseId === caseId) return;
	await tx
		.update(tasks)
		.set({ caseId, version: sql`${tasks.version} + 1` })
		.where(
			and(
				eq(tasks.deadlineId, before.id),
				before.caseId ? eq(tasks.caseId, before.caseId) : isNull(tasks.caseId),
			),
		);
}
