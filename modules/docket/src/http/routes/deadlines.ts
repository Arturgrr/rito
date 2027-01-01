import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { ClosureUseCases } from "../../usecases/closures/index.ts";
import type { DeadlineUseCases } from "../../usecases/deadlines/index.ts";
import type { TaskUseCases } from "../../usecases/tasks/index.ts";
import { createCourtClosureController } from "../controllers/closures/createCourtClosure-controller.ts";
import { deleteCourtClosureController } from "../controllers/closures/deleteCourtClosure-controller.ts";
import { listCourtCalendarsController } from "../controllers/closures/listCourtCalendars-controller.ts";
import { listCourtClosuresController } from "../controllers/closures/listCourtClosures-controller.ts";
import { calculateDeadlineController } from "../controllers/deadlines/calculateDeadline-controller.ts";
import { completeDeadlineController } from "../controllers/deadlines/completeDeadline-controller.ts";
import { confirmDeadlineController } from "../controllers/deadlines/confirmDeadline-controller.ts";
import { createDeadlineController } from "../controllers/deadlines/createDeadline-controller.ts";
import { dismissDeadlineController } from "../controllers/deadlines/dismissDeadline-controller.ts";
import { getDeadlineController } from "../controllers/deadlines/getDeadline-controller.ts";
import { getDeadlineBoardController } from "../controllers/deadlines/getDeadlineBoard-controller.ts";
import { listDeadlinesController } from "../controllers/deadlines/listDeadlines-controller.ts";
import { reopenDeadlineController } from "../controllers/deadlines/reopenDeadline-controller.ts";
import { updateDeadlineController } from "../controllers/deadlines/updateDeadline-controller.ts";
import { completeTaskController } from "../controllers/tasks/completeTask-controller.ts";
import { createTaskController } from "../controllers/tasks/createTask-controller.ts";
import { deleteTaskController } from "../controllers/tasks/deleteTask-controller.ts";
import { listTasksController } from "../controllers/tasks/listTasks-controller.ts";
import { reopenTaskController } from "../controllers/tasks/reopenTask-controller.ts";
import { updateTaskController } from "../controllers/tasks/updateTask-controller.ts";

/** Prazos, tarefas e calendário forense ficam no mesmo endereço, `/deadlines`. */
export function deadlinesRoutes(useCases: {
	deadlines: DeadlineUseCases;
	tasks: TaskUseCases;
	closures: ClosureUseCases;
}): FastifyPluginAsyncZod {
	const { deadlines, tasks, closures } = useCases;
	return async (app) => {
		app.register(listDeadlinesController(deadlines.listDeadlines));
		app.register(getDeadlineBoardController(deadlines.getDeadlineBoard));
		app.register(calculateDeadlineController(deadlines.calculateDeadline));
		app.register(createDeadlineController(deadlines.createDeadline));
		app.register(getDeadlineController(deadlines.getDeadline));
		app.register(updateDeadlineController(deadlines.updateDeadline));
		app.register(confirmDeadlineController(deadlines.confirmDeadline));
		app.register(completeDeadlineController(deadlines.completeDeadline));
		app.register(dismissDeadlineController(deadlines.dismissDeadline));
		app.register(reopenDeadlineController(deadlines.reopenDeadline));
		app.register(listTasksController(tasks.listTasks));
		app.register(createTaskController(tasks.createTask));
		app.register(updateTaskController(tasks.updateTask));
		app.register(completeTaskController(tasks.completeTask));
		app.register(reopenTaskController(tasks.reopenTask));
		app.register(deleteTaskController(tasks.deleteTask));
		app.register(listCourtCalendarsController(closures.listCourtCalendars));
		app.register(listCourtClosuresController(closures.listCourtClosures));
		app.register(createCourtClosureController(closures.createCourtClosure));
		app.register(deleteCourtClosureController(closures.deleteCourtClosure));
	};
}
