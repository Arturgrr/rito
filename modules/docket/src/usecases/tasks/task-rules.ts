import type { CasesApi } from "@rito/contracts";
import type { ModuleDb, Transaction } from "@rito/db";
import {
	AppError,
	type CivilDate,
	type Logger,
	notFound,
	type RequestContext,
	today,
} from "@rito/module-kit";
import {
	DeadlineRepository,
	type Visible,
} from "../../repositories/deadline-repository.ts";
import {
	type TaskRecord,
	TaskRepository,
} from "../../repositories/task-repository.ts";
import { nameOf } from "../deadlines/text.ts";
import { citedCases, textFor } from "../deadlines/visibility.ts";

export interface TaskDeps {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}

export interface TaskInput {
	title: string;
	notes: string | null;
	dueOn: CivilDate | null;
	caseId: string | null;
	deadlineId: string | null;
}

export async function toTaskViews(
	deps: Pick<TaskDeps, "cases" | "logger">,
	ctx: RequestContext,
	rows: readonly TaskRecord[],
) {
	const cited = await citedCases(
		deps,
		ctx,
		rows.map((row) => row.caseId),
	);
	const show = textFor(ctx);
	return rows.map((row) => ({
		id: row.id,
		title: show(row.title),
		notes: show(row.notes),
		status: row.status,
		dueOn: row.dueOn,
		overdue: row.status === "open" && row.dueOn !== null && row.dueOn < today(),
		caseId: row.caseId,
		caseTitle: row.caseId ? show(cited.get(row.caseId)?.title ?? null) : null,
		deadlineId: row.deadlineId,
		createdByKind: row.createdByKind,
		createdByUserId: row.createdByUserId,
		completedAt: row.completedAt?.toISOString() ?? null,
		version: row.version,
		createdAt: row.createdAt.toISOString(),
	}));
}

export async function toTaskView(
	deps: Pick<TaskDeps, "cases" | "logger">,
	ctx: RequestContext,
	row: TaskRecord,
) {
	const [view] = await toTaskViews(deps, ctx, [row]);
	if (!view) throw new Error("task view failed");
	return view;
}

/** Confere o prazo ligado e herda dele o caso, para a tarefa seguir o sigilo do caso. */
export async function resolveTaskCase(
	tx: Transaction,
	visible: Visible,
	data: Pick<TaskInput, "caseId" | "deadlineId">,
): Promise<string | null> {
	if (!data.deadlineId) return data.caseId;
	const deadline = await new DeadlineRepository(tx).findReadableCase(
		data.deadlineId,
		visible,
	);
	if (!deadline) throw notFound("Prazo");
	if (data.caseId && deadline.caseId && data.caseId !== deadline.caseId) {
		throw new AppError(
			"unprocessable",
			"O prazo escolhido é de outro caso. Confira a tarefa.",
		);
	}
	return data.caseId ?? deadline.caseId;
}

/** Toda alteração passa por aqui: confere a versão e o estado, e grava a trilha. */
export async function changeTask(
	deps: TaskDeps,
	ctx: RequestContext,
	id: string,
	version: number,
	options: {
		from: TaskRecord["status"];
		verb: string;
		summary: string;
		set(tx: Transaction, current: TaskRecord): Promise<Partial<TaskRecord>>;
	},
) {
	const row = await deps.db.run(ctx, async ({ tx, audit }) => {
		const tasks = new TaskRepository(tx);
		const current = await tasks.findById(id);
		if (!current) throw notFound("Tarefa");
		const updated = await tasks.updateIfUnchanged(
			id,
			{ version, status: options.from },
			await options.set(tx, current),
		);
		if (!updated) {
			throw new AppError(
				"conflict",
				"Esta tarefa mudou enquanto você olhava. Atualize a tela.",
			);
		}
		await audit({
			action: `task.${options.verb}`,
			entityType: "task",
			entityId: id,
			summary: `${options.summary}: ${nameOf(updated)}.`,
		});
		return updated;
	});
	return toTaskView(deps, ctx, row);
}
