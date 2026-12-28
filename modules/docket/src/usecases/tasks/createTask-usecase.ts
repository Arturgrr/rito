import { actorUserId, type RequestContext } from "@rito/module-kit";
import { TaskRepository } from "../../repositories/task-repository.ts";
import { nameOf } from "../deadlines/text.ts";
import { visibleCases } from "../deadlines/visibility.ts";
import {
	resolveTaskCase,
	type TaskDeps,
	type TaskInput,
	toTaskView,
} from "./task-rules.ts";

/** Pessoa ou agente. A do agente fica marcada em `createdByKind`. */
export class CreateTaskUseCase {
	readonly #deps: TaskDeps;

	constructor(deps: TaskDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, data: TaskInput) {
		const { db, cases } = this.#deps;
		if (data.caseId) await cases.require(ctx, data.caseId);
		const visible = await visibleCases(this.#deps, ctx);
		const row = await db.run(ctx, async ({ tx, audit }) => {
			const caseId = await resolveTaskCase(tx, visible, data);
			const created = await new TaskRepository(tx).create({
				...data,
				caseId,
				tenantId: ctx.tenantId,
				status: "open",
				createdByKind: ctx.actor.kind,
				createdByUserId: actorUserId(ctx),
			});
			await audit({
				action: "task.created",
				entityType: "task",
				entityId: created.id,
				summary: `${ctx.actor.kind === "agent" ? "Tarefa criada por agente de IA" : "Tarefa criada"}: ${nameOf(created)}.`,
			});
			return created;
		});
		return toTaskView(this.#deps, ctx, row);
	}
}
