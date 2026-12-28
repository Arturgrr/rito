import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { TaskRepository } from "../../repositories/task-repository.ts";
import { nameOf } from "../deadlines/text.ts";

export class DeleteTaskUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string): Promise<void> {
		assertHuman(ctx, "task.delete");
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const removed = await new TaskRepository(tx).remove(id);
			if (!removed) throw notFound("Tarefa");
			await audit({
				action: "task.deleted",
				entityType: "task",
				entityId: id,
				summary: `Tarefa apagada: ${nameOf(removed)}.`,
			});
		});
	}
}
