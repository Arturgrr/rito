import { assertHuman, type RequestContext } from "@rito/module-kit";
import {
	changeTask,
	resolveTaskCase,
	type TaskDeps,
	type TaskInput,
} from "./task-rules.ts";

export class UpdateTaskUseCase {
	readonly #deps: TaskDeps;

	constructor(deps: TaskDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: Partial<TaskInput> & { version: number },
	) {
		assertHuman(ctx, "task.edit");
		if (data.caseId) await this.#deps.cases.require(ctx, data.caseId);
		const { version, ...fields } = data;
		return changeTask(this.#deps, ctx, id, version, {
			from: "open",
			verb: "edited",
			summary: "Tarefa alterada",
			async set(tx, current) {
				const next = {
					title: fields.title ?? current.title,
					notes: fields.notes === undefined ? current.notes : fields.notes,
					dueOn: fields.dueOn === undefined ? current.dueOn : fields.dueOn,
					caseId: fields.caseId === undefined ? current.caseId : fields.caseId,
					deadlineId:
						fields.deadlineId === undefined
							? current.deadlineId
							: fields.deadlineId,
				};
				return {
					...next,
					caseId: await resolveTaskCase(tx, "all", next),
				};
			},
		});
	}
}
