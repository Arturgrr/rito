import { createHash } from "node:crypto";
import type { RequestContext } from "@rito/module-kit";
import { asAgent } from "@rito/module-kit/testing";
import { beforeEach, expect, test } from "vitest";
import { isPushEndpoint } from "../../providers/push-provider.ts";
import { DEVICE } from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";

const { createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("a pessoa vê os próprios aparelhos com push e pode tirar um que perdeu", async () => {
	const { push } = office.useCases;
	await push.addPushSubscription.execute(office.user, DEVICE);
	const [device, ...others] = await push.listPushSubscriptions.execute(
		office.user,
	);
	expect(others).toEqual([]);
	expect(device).toEqual({
		id: expect.any(String),
		endpointHash: createHash("sha256").update(DEVICE.endpoint).digest("hex"),
		service: "Google",
		createdAt: expect.any(String),
	});
	const colleague: RequestContext = {
		...office.user,
		actor: { kind: "user", userId: crypto.randomUUID(), role: "member" },
	};
	expect(await push.listPushSubscriptions.execute(colleague)).toEqual([]);
	const id = device?.id ?? "";
	await push.removePushDevice.execute(colleague, id);
	expect(await push.listPushSubscriptions.execute(office.user)).toHaveLength(1);
	await push.removePushDevice.execute(office.user, id);
	expect(await push.listPushSubscriptions.execute(office.user)).toEqual([]);
	const agent = asAgent(office.user);
	for (const attempt of [
		push.listPushSubscriptions.execute(agent),
		push.removePushDevice.execute(agent, id),
	]) {
		await expect(attempt).rejects.toMatchObject({ code: "human_required" });
	}
});

test("push só aceita endereço https de serviço conhecido", async () => {
	for (const endpoint of [
		"https://fcm.googleapis.com/fcm/send/x",
		"https://updates.push.services.mozilla.com/wpush/v2/x",
		"https://web.push.apple.com/x",
		"https://wns2-bl2p.notify.windows.com/w/?token=x",
	]) {
		expect(isPushEndpoint(endpoint), endpoint).toBe(true);
	}
	for (const endpoint of [
		"http://fcm.googleapis.com/x",
		"https://fcm.googleapis.com:8443/x",
		"https://fcm.googleapis.com.evil.com/x",
		"https://evil.com/fcm.googleapis.com",
		"https://user:pw@fcm.googleapis.com/x",
		"https://fcm.googleapis.com@evil.com/x",
		"https://evilpush.apple.com/x",
		"https://127.0.0.1/x",
		"https://169.254.169.254/latest",
		"file:///etc/passwd",
		"x",
	]) {
		expect(isPushEndpoint(endpoint), endpoint).toBe(false);
		await expect(
			office.useCases.push.addPushSubscription.execute(office.user, {
				...DEVICE,
				endpoint,
			}),
		).rejects.toMatchObject({ code: "invalid_input" });
	}
});

test("push com chave malformada é recusado", async () => {
	await expect(
		office.useCases.push.addPushSubscription.execute(office.user, {
			...DEVICE,
			p256dh: `B${"a".repeat(86)}`,
		}),
	).rejects.toMatchObject({ code: "invalid_input" });
});
