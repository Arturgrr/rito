import { assertHuman, type RequestContext } from "@rito/module-kit";
import { changeTask, type TaskDeps } from "./task-rules.ts";

export class CompleteTaskUseCase {
	readonly #deps: TaskDeps;

	constructor(deps: TaskDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, version: number) {
		assertHuman(ctx, "task.complete");
		const { userId } = ctx.actor;
		return changeTask(this.#deps, ctx, id, version, {
			from: "open",
			verb: "completed",
			summary: "Tarefa concluída",
			set: async () => ({
				status: "done",
				completedAt: new Date(),
				completedByUserId: userId,
			}),
		});
	}
}
