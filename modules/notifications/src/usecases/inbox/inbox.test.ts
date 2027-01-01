import { noticeReceived } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { asAgent, testContext } from "@rito/module-kit/testing";
import { beforeEach, expect, test } from "vitest";
import { DEVICE, deadline, notice } from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";

const { createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("um escritório ou pessoa não vê nem marca aviso de outro", async () => {
	office.state.deadlines = [deadline("2026-12-29")];
	await office.runJob("remind-deadlines");
	const [item] = await office.inbox();
	const id = item?.id ?? "";
	const colleague: RequestContext = {
		...office.user,
		actor: { kind: "user", userId: crypto.randomUUID(), role: "owner" },
	};
	const { inbox } = office.useCases;
	for (const stranger of [testContext(), colleague]) {
		expect(await inbox.getUnreadNotificationCount.execute(stranger)).toEqual({
			unread: 0,
		});
		await expect(
			inbox.markNotificationRead.execute(stranger, id),
		).rejects.toMatchObject({
			code: "not_found",
		});
		await inbox.markAllNotificationsRead.execute(stranger, id);
	}
	expect(await inbox.getUnreadNotificationCount.execute(office.user)).toEqual({
		unread: 1,
	});
	await inbox.markNotificationRead.execute(office.user, id);
	expect(await inbox.getUnreadNotificationCount.execute(office.user)).toEqual({
		unread: 0,
	});
});

test("marcar tudo como lido não esconde o que chegou depois", async () => {
	await office.emit(noticeReceived, notice());
	const [seen] = await office.inbox();
	await office.emit(noticeReceived, notice());
	await office.useCases.inbox.markAllNotificationsRead.execute(
		office.user,
		seen?.id ?? "",
	);
	expect(await office.inbox(true)).toHaveLength(1);
});

test("agente de IA não usa nada deste módulo", async () => {
	const agent = asAgent(office.user);
	const { deliveries, inbox, preferences, push } = office.useCases;
	const page = { page: 1, pageSize: 10 };
	const id = crypto.randomUUID();
	for (const attempt of [
		inbox.listNotifications.execute(agent, { ...page, unreadOnly: false }),
		inbox.getUnreadNotificationCount.execute(agent),
		inbox.markNotificationRead.execute(agent, id),
		inbox.markAllNotificationsRead.execute(agent, id),
		deliveries.listNotificationDeliveries.execute(agent, {
			...page,
			failedOnly: false,
		}),
		preferences.listNotificationPreferences.execute(agent),
		preferences.updateNotificationPreference.execute(agent, "digest", {
			inApp: false,
			email: false,
			push: false,
		}),
		push.addPushSubscription.execute(agent, DEVICE),
		push.removePushSubscription.execute(agent, DEVICE.endpoint),
	]) {
		await expect(attempt).rejects.toMatchObject({ code: "human_required" });
	}
});
