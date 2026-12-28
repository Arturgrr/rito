import type { FailedTask } from "@rito/contracts";
import { beforeEach, expect, test } from "vitest";
import { type Office, useOffices } from "../../testing/office.ts";

const { asOwner, createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("tarefa interna que falhou avisa dono e administrador, sem repetir, e aparece no resumo", async () => {
	office.state.members.push({
		userId: crypto.randomUUID(),
		name: "Bia",
		email: "bia@example.com",
		role: "member",
	});
	const failure = (task: string): FailedTask => ({
		id: crypto.randomUUID(),
		module: "deadlines",
		task,
		failedAt: "2026-12-28T09:00:00Z",
	});
	await office.runJob("check-failed-tasks");
	expect(await office.inbox()).toEqual([]);
	office.state.failedTasks = [failure("a")];
	await office.runJob("check-failed-tasks");
	office.state.failedTasks.push(failure("a"));
	await office.runJob("check-failed-tasks");
	const [item, ...others] = await office.inbox(true);
	expect(others).toEqual([]);
	expect(item).toMatchObject({
		category: "system",
		title: "O Rito não conseguiu concluir 2 tarefas internas",
		body: expect.stringContaining("Prazos ou avisos podem estar faltando."),
	});
	const [total] = await asOwner<{ count: string }>(
		"select count(*) from notifications.notifications where tenant_id = $1",
		[office.user.tenantId],
	);
	expect(total?.count).toBe("1");

	await office.useCases.inbox.markNotificationRead.execute(
		office.user,
		item?.id ?? "",
	);
	await office.runJob("check-failed-tasks");
	expect(await office.inbox(true)).toEqual([]);
	office.state.failedTasks.push(failure("b"));
	await office.runJob("check-failed-tasks");
	expect(await office.inbox(true)).toHaveLength(1);

	await office.runJob("send-daily-digest");
	expect(office.mails[0]?.subject).toContain("tarefas internas com falha");
	expect(office.mails[0]?.text).toContain(
		"O Rito não conseguiu concluir 3 tarefas internas. Prazos ou avisos podem estar faltando.",
	);
	office.state.failedTasks = [];
	await office.runJob("check-failed-tasks");
	expect(await office.inbox(true)).toEqual([]);
});
