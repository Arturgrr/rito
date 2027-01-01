import type { AgentTool } from "@rito/module-kit";
import type { DeadlineUseCases } from "../usecases/deadlines/index.ts";
import type { TaskUseCases } from "../usecases/tasks/index.ts";
import { addTaskTool } from "./tools/addTask-tool.ts";
import { calculateDeadlineTool } from "./tools/calculateDeadline-tool.ts";
import { getDeadlineTool } from "./tools/getDeadline-tool.ts";
import { listDeadlinesTool } from "./tools/listDeadlines-tool.ts";
import { proposeDeadlineTool } from "./tools/proposeDeadline-tool.ts";

export const deadlineTools = ({
	deadlines,
	tasks,
}: {
	deadlines: DeadlineUseCases;
	tasks: TaskUseCases;
}): AgentTool[] => [
	listDeadlinesTool(deadlines.listDeadlines),
	getDeadlineTool(deadlines.getDeadline),
	calculateDeadlineTool(deadlines.calculateDeadline),
	proposeDeadlineTool(deadlines.proposeDeadline),
	addTaskTool(tasks.createTask),
];
