import type { RequestContext } from "@rito/module-kit";
import {
	type TaskFilter,
	TaskRepository,
} from "../../repositories/task-repository.ts";
import { visibleCases } from "../deadlines/visibility.ts";
import { type TaskDeps, toTaskViews } from "./task-rules.ts";

export class ListTasksUseCase {
	readonly #deps: TaskDeps;

	constructor(deps: TaskDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		filter: TaskFilter,
		page: { page: number; pageSize: number },
	) {
		const visible = await visibleCases(this.#deps, ctx);
		const { rows, total } = await this.#deps.db.run(ctx, ({ tx }) =>
			new TaskRepository(tx).list(filter, visible, page),
		);
		return { items: await toTaskViews(this.#deps, ctx, rows), total, ...page };
	}
}
