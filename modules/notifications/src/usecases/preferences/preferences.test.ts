import { agentDraftCreated } from "@rito/contracts";
import { beforeEach, expect, test } from "vitest";
import { deadline } from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";

const { createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("preferências: padrão seguro, aviso crítico não some de todos os canais", async () => {
	const { preferences } = office.useCases;
	const off = { inApp: false, email: false, push: false };
	for (const category of [
		"deadline",
		"notice",
		"court_sync",
		"appointment",
	] as const) {
		await expect(
			preferences.updateNotificationPreference.execute(
				office.user,
				category,
				off,
			),
		).rejects.toMatchObject({ code: "unprocessable" });
	}
	await preferences.updateNotificationPreference.execute(
		office.user,
		"deadline",
		{ ...off, inApp: true },
	);
	await preferences.updateNotificationPreference.execute(
		office.user,
		"digest",
		off,
	);
	office.state.deadlines = [deadline("2026-12-29")];
	await office.runJob("remind-deadlines");
	await office.runJob("send-daily-digest");
	expect(office.mails).toEqual([]);
	expect(await office.inbox()).toHaveLength(1);
	expect(
		await preferences.listNotificationPreferences.execute(office.user),
	).toContainEqual({
		category: "deadline",
		inApp: true,
		email: false,
		push: false,
		inAppLocked: true,
	});

	await preferences.updateNotificationPreference.execute(
		office.user,
		"document",
		off,
	);
	await office.emit(agentDraftCreated, {
		documentId: crypto.randomUUID(),
		title: "x",
		caseId: null,
	});
	expect(await office.inbox()).toHaveLength(1);
});
