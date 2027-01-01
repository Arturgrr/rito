import type { Transaction } from "@rito/db";
import { type CivilDate, today } from "@rito/module-kit";
import {
	and,
	asc,
	count,
	eq,
	getColumns,
	inArray,
	isNull,
	lt,
	lte,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import { deadlines, tasks } from "../database/schema/index.ts";
import { readableDeadline, type Visible } from "./deadline-repository.ts";

export type TaskRecord = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;

export interface TaskFilter {
	status?: TaskRecord["status"] | undefined;
	caseId?: string | undefined;
	deadlineId?: string | undefined;
	to?: CivilDate | undefined;
	overdue?: boolean | undefined;
}

export class TaskRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async findById(id: string): Promise<TaskRecord | undefined> {
		const [row] = await this.#tx.select().from(tasks).where(eq(tasks.id, id));
		return row;
	}

	async list(
		filter: TaskFilter,
		visible: Visible,
		page: { page: number; pageSize: number },
	): Promise<{ rows: TaskRecord[]; total: number }> {
		const where = and(
			filter.status ? eq(tasks.status, filter.status) : undefined,
			filter.caseId ? eq(tasks.caseId, filter.caseId) : undefined,
			filter.deadlineId ? eq(tasks.deadlineId, filter.deadlineId) : undefined,
			filter.to ? lte(tasks.dueOn, filter.to) : undefined,
			filter.overdue
				? and(eq(tasks.status, "open"), lt(tasks.dueOn, today()))
				: undefined,
			taskVisibility(visible),
		);
		const [counted] = await this.#tx
			.select({ total: count() })
			.from(tasks)
			.leftJoin(deadlines, eq(deadlines.id, tasks.deadlineId))
			.where(where);
		const rows = await this.#tx
			.select(getColumns(tasks))
			.from(tasks)
			.leftJoin(deadlines, eq(deadlines.id, tasks.deadlineId))
			.where(where)
			.orderBy(sql`${tasks.dueOn} asc nulls last`, asc(tasks.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: counted?.total ?? 0 };
	}

	async create(task: NewTask): Promise<TaskRecord> {
		const [row] = await this.#tx.insert(tasks).values(task).returning();
		if (!row) throw new Error("task insert failed");
		return row;
	}

	/** Devolve `undefined` se a tarefa já não está na versão e no estado esperados. */
	async updateIfUnchanged(
		id: string,
		expected: { version: number; status: TaskRecord["status"] },
		patch: Partial<TaskRecord>,
	): Promise<TaskRecord | undefined> {
		const [row] = await this.#tx
			.update(tasks)
			.set({ ...patch, version: sql`${tasks.version} + 1` })
			.where(
				and(
					eq(tasks.id, id),
					eq(tasks.version, expected.version),
					eq(tasks.status, expected.status),
				),
			)
			.returning();
		return row;
	}

	/** Troca o caso das tarefas do prazo que estavam em `from`; as de outro caso ficam. */
	async moveByDeadline(
		deadlineId: string,
		{ from, to }: { from: string | null; to: string | null },
	): Promise<void> {
		await this.#tx
			.update(tasks)
			.set({ caseId: to, version: sql`${tasks.version} + 1` })
			.where(
				and(
					eq(tasks.deadlineId, deadlineId),
					from ? eq(tasks.caseId, from) : isNull(tasks.caseId),
				),
			);
	}

	/** Devolve o título do que foi apagado, ou `undefined` se não existia. */
	async remove(id: string): Promise<{ title: string } | undefined> {
		const [removed] = await this.#tx
			.delete(tasks)
			.where(eq(tasks.id, id))
			.returning({ title: tasks.title });
		return removed;
	}
}

/** Tarefa ligada a prazo que o agente não pode ler também some. Exige `leftJoin` com `deadlines`. */
function taskVisibility(visible: Visible): SQL | undefined {
	if (visible === "all") return undefined;
	return and(
		or(
			isNull(tasks.caseId),
			inArray(
				tasks.caseId,
				visible.map((item) => item.id),
			),
		),
		or(isNull(tasks.deadlineId), readableDeadline(visible)),
	);
}
