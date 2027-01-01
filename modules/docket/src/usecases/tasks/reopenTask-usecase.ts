import { assertHuman, type RequestContext } from "@rito/module-kit";
import { changeTask, type TaskDeps } from "./task-rules.ts";

export class ReopenTaskUseCase {
	readonly #deps: TaskDeps;

	constructor(deps: TaskDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, version: number) {
		assertHuman(ctx, "task.reopen");
		return changeTask(this.#deps, ctx, id, version, {
			from: "done",
			verb: "reopened",
			summary: "Tarefa reaberta",
			set: async () => ({
				status: "open",
				completedAt: null,
				completedByUserId: null,
			}),
		});
	}
}
