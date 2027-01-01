import { CompleteTaskUseCase } from "./completeTask-usecase.ts";
import { CreateTaskUseCase } from "./createTask-usecase.ts";
import { DeleteTaskUseCase } from "./deleteTask-usecase.ts";
import { ListTasksUseCase } from "./listTasks-usecase.ts";
import { ReopenTaskUseCase } from "./reopenTask-usecase.ts";
import type { TaskDeps } from "./task-rules.ts";
import { UpdateTaskUseCase } from "./updateTask-usecase.ts";

export function createTaskUseCases(deps: TaskDeps) {
	return {
		completeTask: new CompleteTaskUseCase(deps),
		createTask: new CreateTaskUseCase(deps),
		deleteTask: new DeleteTaskUseCase(deps),
		listTasks: new ListTasksUseCase(deps),
		reopenTask: new ReopenTaskUseCase(deps),
		updateTask: new UpdateTaskUseCase(deps),
	};
}

export type TaskUseCases = ReturnType<typeof createTaskUseCases>;
