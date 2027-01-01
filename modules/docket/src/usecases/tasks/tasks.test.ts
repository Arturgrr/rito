import { addDays, today } from "@rito/module-kit";
import { expect, test } from "vitest";
import {
	addCase,
	ctx,
	deadlines,
	manual,
	PAGE,
	setupDeadlines,
	tasks,
} from "../../testing/deadlines.ts";

setupDeadlines();

test("tarefa herda o caso do prazo, conclui e reabre", async () => {
	const caseId = addCase();
	const deadline = await deadlines.createDeadline.execute(ctx, {
		...manual,
		caseId,
	});
	const task = await tasks.createTask.execute(ctx, {
		title: "Separar documentos",
		notes: null,
		dueOn: addDays(today(), -1),
		caseId: null,
		deadlineId: deadline.id,
	});
	expect(task).toMatchObject({ caseId, overdue: true });
	const done = await tasks.completeTask.execute(ctx, task.id, task.version);
	expect(done).toMatchObject({ status: "done", overdue: false });
	await expect(
		tasks.completeTask.execute(ctx, task.id, task.version),
	).rejects.toMatchObject({ code: "conflict" });
	const open = await tasks.reopenTask.execute(ctx, task.id, done.version);
	expect(open).toMatchObject({ status: "open", completedAt: null });
	await tasks.deleteTask.execute(ctx, task.id);
	expect((await tasks.listTasks.execute(ctx, {}, PAGE)).total).toBe(0);
});
