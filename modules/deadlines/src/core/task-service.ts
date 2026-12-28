import type { CasesApi } from "@rito/contracts";
import type { ModuleDb, Transaction } from "@rito/db";
import {
	AppError,
	actorUserId,
	assertHuman,
	type CivilDate,
	type Logger,
	notFound,
	type RequestContext,
	today,
} from "@rito/module-kit";
import {
	and,
	asc,
	count,
	eq,
	getColumns,
	lt,
	lte,
	type SQL,
	sql,
} from "drizzle-orm";
import { deadlines, tasks } from "../persistence/schema.ts";
import {
	agentVisibleCases,
	caseTitles,
	deadlineVisibility,
	isMaskedForAgent,
	taskVisibility,
	textFor,
} from "./visibility.ts";

type TaskRow = typeof tasks.$inferSelect;

export interface TaskInput {
	title: string;
	notes: string | null;
	dueOn: CivilDate | null;
	caseId: string | null;
	deadlineId: string | null;
}

export interface TaskFilter {
	status?: TaskRow["status"] | undefined;
	caseId?: string | undefined;
	deadlineId?: string | undefined;
	to?: CivilDate | undefined;
	overdue?: boolean | undefined;
}

export function createTaskService(input: {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}) {
	const { db, cases, logger } = input;

	const visibleTo = (ctx: RequestContext) =>
		agentVisibleCases(cases, ctx, (work) => db.run(ctx, work));

	async function toViews(ctx: RequestContext, rows: readonly TaskRow[]) {
		const titles = await caseTitles(
			cases,
			logger,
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
			overdue:
				row.status === "open" && row.dueOn !== null && row.dueOn < today(),
			caseId: row.caseId,
			caseTitle: row.caseId ? show(titles.get(row.caseId) ?? null) : null,
			deadlineId: row.deadlineId,
			createdByKind: row.createdByKind,
			createdByUserId: row.createdByUserId,
			completedAt: row.completedAt?.toISOString() ?? null,
			version: row.version,
			createdAt: row.createdAt.toISOString(),
		}));
	}

	async function viewOf(ctx: RequestContext, row: TaskRow) {
		const [view] = await toViews(ctx, [row]);
		if (!view) throw new Error("task view failed");
		return view;
	}

	/** Confere o prazo ligado e herda dele o caso, para a tarefa seguir o sigilo do caso. */
	async function resolveCase(
		ctx: RequestContext,
		tx: Transaction,
		visibility: SQL | undefined,
		data: Pick<TaskInput, "caseId" | "deadlineId">,
	): Promise<string | null> {
		if (!data.deadlineId) return data.caseId;
		const [deadline] = await tx
			.select({ caseId: deadlines.caseId, noticeId: deadlines.noticeId })
			.from(deadlines)
			.where(and(eq(deadlines.id, data.deadlineId), visibility));
		if (!deadline || isMaskedForAgent(ctx, deadline)) throw notFound("Prazo");
		if (data.caseId && deadline.caseId && data.caseId !== deadline.caseId) {
			throw new AppError(
				"unprocessable",
				"O prazo escolhido é de outro caso. Confira a tarefa.",
			);
		}
		return data.caseId ?? deadline.caseId;
	}

	async function change(
		ctx: RequestContext,
		id: string,
		version: number,
		options: {
			from: TaskRow["status"];
			verb: string;
			summary: string;
			set(tx: Transaction, current: TaskRow): Promise<Partial<TaskRow>>;
		},
	) {
		const row = await db.run(ctx, async ({ tx, audit }) => {
			const [current] = await tx.select().from(tasks).where(eq(tasks.id, id));
			if (!current) throw notFound("Tarefa");
			const [updated] = await tx
				.update(tasks)
				.set({
					...(await options.set(tx, current)),
					version: sql`${tasks.version} + 1`,
				})
				.where(
					and(
						eq(tasks.id, id),
						eq(tasks.version, version),
						eq(tasks.status, options.from),
					),
				)
				.returning();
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
				summary: options.summary,
			});
			return updated;
		});
		return viewOf(ctx, row);
	}

	return {
		async list(
			ctx: RequestContext,
			filter: TaskFilter,
			page: { page: number; pageSize: number },
		) {
			const where = and(
				filter.status ? eq(tasks.status, filter.status) : undefined,
				filter.caseId ? eq(tasks.caseId, filter.caseId) : undefined,
				filter.deadlineId ? eq(tasks.deadlineId, filter.deadlineId) : undefined,
				filter.to ? lte(tasks.dueOn, filter.to) : undefined,
				filter.overdue
					? and(eq(tasks.status, "open"), lt(tasks.dueOn, today()))
					: undefined,
				taskVisibility(await visibleTo(ctx)),
			);
			const { rows, total } = await db.run(ctx, async ({ tx }) => {
				const [counted] = await tx
					.select({ total: count() })
					.from(tasks)
					.leftJoin(deadlines, eq(deadlines.id, tasks.deadlineId))
					.where(where);
				const rows = await tx
					.select(getColumns(tasks))
					.from(tasks)
					.leftJoin(deadlines, eq(deadlines.id, tasks.deadlineId))
					.where(where)
					.orderBy(sql`${tasks.dueOn} asc nulls last`, asc(tasks.id))
					.limit(page.pageSize)
					.offset((page.page - 1) * page.pageSize);
				return { rows, total: counted?.total ?? 0 };
			});
			return { items: await toViews(ctx, rows), total, ...page };
		},

		/** Pessoa ou agente. A do agente fica marcada em `createdByKind`. */
		async add(ctx: RequestContext, data: TaskInput) {
			if (data.caseId) await cases.require(ctx, data.caseId);
			const visibility = deadlineVisibility(await visibleTo(ctx));
			const row = await db.run(ctx, async ({ tx, audit }) => {
				const caseId = await resolveCase(ctx, tx, visibility, data);
				const [created] = await tx
					.insert(tasks)
					.values({
						...data,
						caseId,
						tenantId: ctx.tenantId,
						status: "open",
						createdByKind: ctx.actor.kind,
						createdByUserId: actorUserId(ctx),
					})
					.returning();
				if (!created) throw new Error("task insert failed");
				await audit({
					action: "task.created",
					entityType: "task",
					entityId: created.id,
					summary:
						ctx.actor.kind === "agent"
							? "Tarefa criada por agente de IA."
							: "Tarefa criada.",
				});
				return created;
			});
			return viewOf(ctx, row);
		},

		async edit(
			ctx: RequestContext,
			id: string,
			data: Partial<TaskInput> & { version: number },
		) {
			assertHuman(ctx, "task.edit");
			if (data.caseId) await cases.require(ctx, data.caseId);
			const { version, ...fields } = data;
			return change(ctx, id, version, {
				from: "open",
				verb: "edited",
				summary: "Tarefa alterada.",
				async set(tx, current) {
					const next = {
						title: fields.title ?? current.title,
						notes: fields.notes === undefined ? current.notes : fields.notes,
						dueOn: fields.dueOn === undefined ? current.dueOn : fields.dueOn,
						caseId:
							fields.caseId === undefined ? current.caseId : fields.caseId,
						deadlineId:
							fields.deadlineId === undefined
								? current.deadlineId
								: fields.deadlineId,
					};
					return {
						...next,
						caseId: await resolveCase(ctx, tx, undefined, next),
					};
				},
			});
		},

		async complete(ctx: RequestContext, id: string, version: number) {
			assertHuman(ctx, "task.complete");
			const { userId } = ctx.actor;
			return change(ctx, id, version, {
				from: "open",
				verb: "completed",
				summary: "Tarefa concluída.",
				set: async () => ({
					status: "done",
					completedAt: new Date(),
					completedByUserId: userId,
				}),
			});
		},

		async reopen(ctx: RequestContext, id: string, version: number) {
			assertHuman(ctx, "task.reopen");
			return change(ctx, id, version, {
				from: "done",
				verb: "reopened",
				summary: "Tarefa reaberta.",
				set: async () => ({
					status: "open",
					completedAt: null,
					completedByUserId: null,
				}),
			});
		},

		async remove(ctx: RequestContext, id: string) {
			assertHuman(ctx, "task.delete");
			await db.run(ctx, async ({ tx, audit }) => {
				const [removed] = await tx
					.delete(tasks)
					.where(eq(tasks.id, id))
					.returning({ id: tasks.id });
				if (!removed) throw notFound("Tarefa");
				await audit({
					action: "task.deleted",
					entityType: "task",
					entityId: id,
					summary: "Tarefa apagada.",
				});
			});
		},
	};
}
export type TaskService = ReturnType<typeof createTaskService>;
